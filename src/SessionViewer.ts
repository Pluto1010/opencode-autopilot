import inquirer from 'inquirer';

export class SessionViewer {
  baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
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

  async subscribeToSession(sessionId: string, directory?: string) {
    console.log(`Subscribing to events for session ${sessionId}...`);
    if (directory && directory !== 'Unknown Project (global)' && directory !== '/') {
      console.log(`Using directory context: ${directory}`);
    }
    console.log(`Press CTRL+C to abort and exit.`);

    try {
      const url = directory 
        ? `${this.baseUrl}event?directory=${encodeURIComponent(directory)}` 
        : `${this.baseUrl}event`;
        
      const res = await fetch(url, {
        headers: { Accept: 'text/event-stream' }
      });
      if (!res.ok || !res.body) throw new Error(`Failed to fetch events: ${res.statusText}`);

      // Basic stream reading
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      // Handle CTRL+C gracefully
      process.on('SIGINT', () => {
        console.log('\nAborting subscription...');
        reader.cancel();
        process.exit(0);
      });

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        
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
              
              if (eventSessionId === sessionId) {
                console.log(`[Event] ${eventType || event.type}:`, JSON.stringify(event.properties || event));
              } else if (!eventSessionId) {
                console.log(`[Global Event] ${eventType || event.type}:`, JSON.stringify(event.properties || event));
              } else {
                // To debug events from other sessions arriving in this stream:
                // console.log(`[Ignored Event for ${eventSessionId}] ${eventType || event.type}`);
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
