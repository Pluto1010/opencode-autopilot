import { SessionViewer } from './SessionViewer';

const url = 'http://10.0.2.1:4096/';
const viewer = new SessionViewer(url);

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
