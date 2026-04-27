import { SessionViewer } from './src/SessionViewer.js';

const url = 'http://10.0.2.1:4096/';
const viewer = new SessionViewer(url);

async function printList() {
  console.log('Fetching active projects and sessions...');
  const projectsWithSessions = await viewer.getActiveProjectsWithSessions();
  const choices = viewer.formatForSelection(projectsWithSessions);

  for (const choice of choices) {
    if (choice.type === 'separator') {
      console.log(choice.line);
    } else {
      console.log(choice.name);
    }
  }
}

printList().catch(console.error);
