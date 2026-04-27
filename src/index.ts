import { SessionViewer } from './SessionViewer';
import * as fs from 'fs';
import * as path from 'path';

let opencodeUrl = 'http://127.0.0.1:3100/';
let ollamaUrl = 'http://127.0.0.1:11434';
let autopilotPrompt = "Based on this summary, if the model is waiting for a simple confirmation to proceed, reply with 'continue'. Otherwise, reply with 'none'. Only output the exact reply string, nothing else.";

try {
  const configPath = path.resolve(process.cwd(), 'config.json');
  if (fs.existsSync(configPath)) {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    if (config.opencode?.url) opencodeUrl = config.opencode.url;
    if (config.ollama?.url) ollamaUrl = config.ollama.url;
    if (config.autopilot?.prompt) autopilotPrompt = config.autopilot.prompt;
  }
} catch (e) {
  console.warn('Failed to parse config.json, using defaults.');
}

const viewer = new SessionViewer(opencodeUrl, ollamaUrl, autopilotPrompt);

const sessionIdArg = process.argv[2];

if (sessionIdArg) {
  console.log(`Starting with provided session ID: ${sessionIdArg}`);
  
  // We need the directory context for the session to subscribe successfully.
  // We can fetch all projects and their sessions to locate it.
  viewer.getActiveProjectsWithSessions().then(async (projects) => {
    let targetDirectory: string | undefined;
    for (const p of projects) {
      if (p.sessions.some((s: any) => s.id === sessionIdArg)) {
        targetDirectory = p.worktree;
        break;
      }
    }
    
    await viewer.subscribeToSession(sessionIdArg, targetDirectory);
  }).catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
  });

} else {
  viewer.runInteractive().catch(err => {
    console.error('Fatal error:', err);
    process.exit(1);
  });
}
