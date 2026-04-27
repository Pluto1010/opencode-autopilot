import inquirer from 'inquirer';
import { Ollama } from 'ollama';

export class SessionViewer {
  baseUrl: string;
  ollama: Ollama;
  ollamaUrl: string;
  autopilotPrompt: string;

  constructor(baseUrl: string, ollamaUrl: string, autopilotPrompt: string) {
    this.baseUrl = baseUrl;
    this.ollamaUrl = ollamaUrl;
    this.ollama = new Ollama({ host: ollamaUrl });
    this.autopilotPrompt = autopilotPrompt;
  }

  async getProjects() {
    const res = await fetch(`${this.baseUrl}project`);
    if (!res.ok) throw new Error(`Failed to fetch projects: ${res.statusText}`);
    return await res.json() as any[];
  }

  async getSessions(worktree?: string) {
    const url = worktree 
      ? `${this.baseUrl}session?directory=${encodeURIComponent(worktree)}&limit=1000` 
      : `${this.baseUrl}session?limit=1000`;
    const res = await fetch(url);
    if (!res.ok) {
      if (res.status === 500) {
        // The server might throw a 500 if the directory doesn't exist anymore or it's uninitialized,
        // let's gracefully return an empty array instead of crashing everything.
        return [];
      }
      throw new Error(`Failed to fetch sessions: ${res.statusText}`);
    }
    return await res.json() as any[];
  }

  async getActiveProjectsWithSessions() {
    const projects = await this.getProjects();
    
    // Fetch sessions for all projects concurrently
    const projectSessionsPromises = projects.map(async (project: any) => {
      try {
        const sessions = await this.getSessions(project.worktree);
        return { project, sessions };
      } catch (err) {
        console.error(`Warning: Failed to fetch sessions for project ${project.id}`, err);
        return { project, sessions: [] };
      }
    });

    const projectSessionsResults = await Promise.all(projectSessionsPromises);

    // Build a map of projects to hold their sessions
    const projectMap = new Map();
    for (const { project, sessions } of projectSessionsResults) {
      if (!projectMap.has(project.id)) {
        projectMap.set(project.id, { ...project, sessions: [] });
      }
      const existing = projectMap.get(project.id);
      
      // Merge sessions, ensuring no duplicates by ID just in case
      const sessionMap = new Map(existing.sessions.map((s: any) => [s.id, s]));
      for (const s of sessions) {
        sessionMap.set(s.id, s);
      }
      existing.sessions = Array.from(sessionMap.values());
    }

    const enrichedProjects = Array.from(projectMap.values()).map((project: any) => {
      const projectSessions = project.sessions;
      
      // Sort sessions by updated time descending
      projectSessions.sort((a: any, b: any) => {
        const aTime = a.time?.updated || a.time?.created || 0;
        const bTime = b.time?.updated || b.time?.created || 0;
        return bTime - aTime;
      });

      return {
        ...project,
        sessions: projectSessions
      };
    });

    // Sort projects by the updated time of their most recent session
    enrichedProjects.sort((a: any, b: any) => {
      const aTime = a.sessions.length > 0 ? (a.sessions[0].time?.updated || a.sessions[0].time?.created || 0) : 0;
      const bTime = b.sessions.length > 0 ? (b.sessions[0].time?.updated || b.sessions[0].time?.created || 0) : 0;
      return bTime - aTime;
    });

    return enrichedProjects;
  }

  formatForSelection(projectsWithSessions: any[]) {
    const choices: any[] = [];
    for (const project of projectsWithSessions) {
      if (project.sessions && project.sessions.length > 0) {
        choices.push(new inquirer.Separator(`=== Project: ${project.worktree} ===`));
        // Use the last directory of the worktree path as the project name
        let projectName = project.id;
        if (project.worktree && project.worktree !== '/') {
          projectName = project.worktree.split('/').filter(Boolean).pop() || project.id;
        } else if (project.worktree === '/') {
          projectName = 'Global';
        }

        for (const session of project.sessions) {
          const displayTitle = session.title || session.slug || 'Untitled Session';
          choices.push({
            name: `  [${projectName}] ${displayTitle}`,
            value: { id: session.id, directory: project.worktree },
          });
        }
      }
    }
    return choices;
  }

  /**
   * Strip high-volume, low-signal fields from raw event data before sending to Ollama.
   * Raw LLM output chunks (part.content) and tool output blobs can dominate the token
   * budget while adding little summarization value.
   */
  slimEvents(events: any[]): any[] {
    return events.map(e => {
      const slim: any = {};
      // Always keep the structural/metadata fields
      if (e.type !== undefined) slim.type = e.type;
      if (e.info !== undefined) {
        // Drop large nested content but keep finish/status signals
        slim.info = {
          ...(e.info.finish !== undefined ? { finish: e.info.finish } : {}),
          ...(e.info.error !== undefined ? { error: e.info.error } : {}),
          ...(e.info.id !== undefined ? { id: e.info.id } : {}),
          ...(e.info.parentID !== undefined ? { parentID: e.info.parentID } : {}),
        };
      }
      if (e.part !== undefined) {
        // Keep the part type and reason (stop/tool_use/etc) but drop raw text content
        slim.part = {
          ...(e.part.type !== undefined ? { type: e.part.type } : {}),
          ...(e.part.reason !== undefined ? { reason: e.part.reason } : {}),
          // Keep tool name/input (compact) but not tool output (can be huge)
          ...(e.part.tool !== undefined ? { tool: e.part.tool } : {}),
          ...(e.part.input !== undefined ? { input: e.part.input } : {}),
          // Truncate any text content to a short preview
          ...(e.part.content !== undefined
            ? { content: String(e.part.content).slice(0, 200) }
            : {}),
        };
      }
      if (e.sessionID !== undefined) slim.sessionID = e.sessionID;
      return slim;
    });
  }

  async generateSummary(sessionId: string, events: any[], timeoutMs = 120_000) {
    try {
      const slimmed = this.slimEvents(events);
      const prompt = `Please summarize the following opencode events concisely. Describe the reasoning process and the outcome:\n\n${JSON.stringify(slimmed)}`;
      const response = await this.ollama.chat({
        model: 'gemma4:e4b',
        messages: [{ role: 'user', content: prompt }],
        stream: true,
        options: {
          num_ctx: 32768,   // Use the model's larger context window
          num_predict: 1024, // Keep the summary concise
          temperature: 0.2,  // More deterministic for summarization
        },
      });

      console.log(`\n\n--- [Ollama Summary Started] ---`);
      let summary = '';
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        response.abort();
      }, timeoutMs);

      try {
        for await (const part of response) {
          process.stdout.write(part.message.content);
          summary += part.message.content;
        }
      } finally {
        clearTimeout(timer);
      }

      if (timedOut) {
        console.error(`\n[Ollama Error]: Summary timed out after ${timeoutMs / 1000}s\n`);
        return;
      }
      console.log(`\n--- [Ollama Summary Completed] ---\n`);

      // Evaluate whether to reply
      if (this.autopilotPrompt && summary) {
        const evalPrompt = `${this.autopilotPrompt}\n\nSummary:\n${summary}`;
        let evalTimedOut = false;
        const evalTimer = setTimeout(() => {
          evalTimedOut = true;
          this.ollama.abort();
        }, timeoutMs);
        try {
          const evalResponse = await this.ollama.chat({
            model: 'gemma4:e4b',
            messages: [{ role: 'user', content: evalPrompt }],
            stream: false,
            options: {
              num_ctx: 8192,
              num_predict: 512,
              temperature: 0.2,
            },
          });
          clearTimeout(evalTimer);
          if (evalTimedOut) {
            console.error(`\n[Ollama Error]: Eval timed out after ${timeoutMs / 1000}s\n`);
            return;
          }
          const replyText = evalResponse.message.content.trim();

          console.log(`\n[Autopilot Eval] Decided reply: "${replyText}"`);
          if (replyText.toLowerCase() !== 'none' && replyText !== '') {
            await this.sendReply(sessionId, replyText);
          }
        } catch (evalError: any) {
          clearTimeout(evalTimer);
          if (evalTimedOut) {
            console.error(`\n[Ollama Error]: Eval timed out after ${timeoutMs / 1000}s\n`);
          } else {
            throw evalError;
          }
        }
      }
    } catch (error: any) {
      console.error(`\n[Ollama Error]: ${error.message}\n`);
    }
  }

  async sendReply(sessionId: string, text: string) {
    try {
      console.log(`\n[Autopilot] Sending reply to session ${sessionId}...`);
      const url = `${this.baseUrl}session/${sessionId}/message`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          parts: [{ type: 'text', text }]
        })
      });
      if (!res.ok) {
        let errorBody = '';
        try {
          errorBody = await res.text();
        } catch (e) {}
        throw new Error(`Failed to send message: ${res.statusText}${errorBody ? ` - ${errorBody}` : ''}`);
      }
      console.log(`[Autopilot] Reply sent successfully.\n`);
    } catch (error: any) {
      console.error(`[Autopilot Error]: Could not send reply: ${error.message}\n`);
    }
  }

  async subscribeToSession(sessionId: string, directory?: string) {
    console.log(`Subscribing to events for session ${sessionId}...`);
    if (directory && directory !== 'Unknown Project (global)' && directory !== '/') {
      console.log(`Using directory context: ${directory}`);
    }
    
    // Track child sessions so their events aren't ignored
    const trackedSessionIds = new Set<string>([sessionId]);
    
    // Check Ollama connection
    try {
      const models = await this.ollama.list();
      console.log(`Connected to Ollama at ${this.ollamaUrl} (Found ${models.models?.length || 0} models)`);
    } catch (e) {
      console.log(`Could not connect to Ollama: ${(e as Error).message}`);
    }

    console.log(`Press CTRL+C to abort and exit.`);

    try {
      const url = directory 
        ? `${this.baseUrl}event?directory=${encodeURIComponent(directory)}&reconnect=true` 
        : `${this.baseUrl}event?reconnect=true`;
        
      const res = await fetch(url, {
        headers: { Accept: 'text/event-stream' }
      });
      if (!res.ok || !res.body) throw new Error(`Failed to fetch events: ${res.statusText}`);

      // Basic stream reading
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let eventBucket: any[] = [];

      // Handle CTRL+C gracefully
      process.on('SIGINT', () => {
        console.log('\nAborting subscription...');
        reader.cancel();
        process.exit(0);
      });

      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          console.log('Stream ended by server. Reconnecting in 5 seconds...');
          setTimeout(() => this.subscribeToSession(sessionId, directory), 5000);
          break;
        }
        
        buffer += decoder.decode(value, { stream: true });
        let newLines = buffer.split('\n\n');
        buffer = newLines.pop() || ''; // keep the last partial piece

        for (const block of newLines) {
          if (!block.trim()) continue;
          let eventType = 'message';
          let data = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) eventType = line.substring(6).trim();
            if (line.startsWith('data:')) data += line.substring(5).trim();
          }
          if (data) {
            try {
              const event = JSON.parse(data);
              const eventSessionId = event.properties?.sessionID || event.properties?.info?.id || event.properties?.session_id;
              const parentId = event.properties?.info?.parentID;
              
              // Track child sessions of our root session
              if (parentId && trackedSessionIds.has(parentId) && eventSessionId) {
                trackedSessionIds.add(eventSessionId);
              }
              if (event.properties?.info?.parentID && trackedSessionIds.has(event.properties.info.parentID)) {
                trackedSessionIds.add(event.properties.info.id);
              }
              
              if (eventSessionId && trackedSessionIds.has(eventSessionId)) {
                const eventData = event.properties || event;
                console.log(`[Event] ${eventType || event.type}:`, JSON.stringify(eventData));
                
                // Do not add effectively empty messages to the bucket
                const isEffectivelyEmpty = Object.keys(eventData).length === 0 || 
                  (Object.keys(eventData).length === 1 && (eventData.sessionID !== undefined || eventData.session_id !== undefined));
                
                if (!isEffectivelyEmpty) {
                  eventBucket.push(eventData);
                }

                // Detect stop message
                if (eventData.info?.finish === 'stop' || eventData.part?.reason === 'stop') {
                  const workingMemory = [...eventBucket];
                  eventBucket = []; // clear bucket
                  
                  // Only run summary if we have more than just the stop event itself
                  if (workingMemory.length > 1) {
                    // Run summary generation asynchronously
                    this.generateSummary(sessionId, workingMemory);
                  }
                }
              } else if (!eventSessionId) {
                console.log(`[Global Event] ${eventType || event.type}:`, JSON.stringify(event.properties || event));
              } else {
                // Debug events from other sessions arriving in this stream
                console.log(`[Other Session sess=${eventSessionId}] ${eventType || event.type}:`, JSON.stringify(event.properties || event).substring(0, 250));
              }
            } catch(e) {}
          }
        }
      }
    } catch (err: any) {
      if (err.name === 'AbortError' || err.message === 'canceled') {
        console.log('Stream aborted.');
      } else {
        console.error('Error while streaming events:', err);
      }
    }
  }

  async runInteractive() {
    console.log('Fetching active projects and sessions...');
    const projectsWithSessions = await this.getActiveProjectsWithSessions();
    const choices = this.formatForSelection(projectsWithSessions);

    if (choices.length === 0) {
      console.log('No active sessions found across any projects.');
      return;
    }

    const answers = await inquirer.prompt([
      {
        type: 'list',
        name: 'sessionContext',
        message: 'Select a session to monitor:',
        choices,
        pageSize: 15,
      },
    ]);

    const { id, directory } = answers.sessionContext;
    await this.subscribeToSession(id, directory);
  }
}
