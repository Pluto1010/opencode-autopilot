import { SessionViewer } from '../src/SessionViewer';

// Mock fetch
global.fetch = jest.fn((url: string) => {
  if (url.endsWith('project')) {
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve([
        { id: 'p1', worktree: '/my/project' },
        { id: 'p2', worktree: '/another/oldproject' },
        { id: 'p3', worktree: '/orphan' }
      ])
    } as any);
  }
  if (url.includes('session')) {
    if (url.includes('my%2Fproject')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve([
          { id: 's1', projectID: 'p1', title: 'Task 1', time: { updated: 100 } },
          { id: 's2', projectID: 'p1', title: 'Task 2', time: { updated: 300 } }
        ])
      } as any);
    } else if (url.includes('another%2Foldproject')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve([
          { id: 's3', projectID: 'p2', title: 'Task 3', time: { updated: 200 } }
        ])
      } as any);
    } else if (url.includes('orphan')) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve([
          { id: 's4', projectID: 'p3', title: 'Orphan Task', time: { updated: 400 } }
        ])
      } as any);
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) } as any);
  }
  return Promise.reject(new Error('not found'));
}) as any;

jest.mock('@opencode-ai/sdk', () => {
  return {
    createOpencodeClient: jest.fn().mockImplementation(() => {
      return {
        event: {
          list: jest.fn(() => {
            return Promise.resolve({
              [Symbol.asyncIterator]() {
                let count = 0;
                return {
                  next() {
                    if (count === 0) {
                      count++;
                      return Promise.resolve({ value: { type: 'session.updated', properties: { info: { id: 's1' } } }, done: false });
                    }
                    return Promise.resolve({ done: true });
                  }
                };
              },
              controller: { abort: jest.fn() }
            });
          })
        }
      };
    })
  };
});

describe('SessionViewer', () => {
  let viewer: SessionViewer;

  beforeEach(() => {
    viewer = new SessionViewer('http://127.0.0.1:3100/', 'http://127.0.0.1:11434');
  });

  it('should fetch projects and sessions and map them together, including orphans, and sort by updated time', async () => {
    const projectsWithSessions = await viewer.getActiveProjectsWithSessions();
    expect(projectsWithSessions).toHaveLength(3); // p1, p2, plus the orphan p3

    // The order should be p3 (400), p1 (300), p2 (200)
    expect(projectsWithSessions[0].id).toBe('p3');
    expect(projectsWithSessions[0].sessions[0].id).toBe('s4');

    expect(projectsWithSessions[1].id).toBe('p1');
    expect(projectsWithSessions[1].sessions).toHaveLength(2);
    // Task 2 is newer in p1, so it should be first
    expect(projectsWithSessions[1].sessions[0].id).toBe('s2');
    expect(projectsWithSessions[1].sessions[1].id).toBe('s1');

    expect(projectsWithSessions[2].id).toBe('p2');
    expect(projectsWithSessions[2].sessions[0].id).toBe('s3');
  });

  it('should format projects and sessions nicely for selection with project prefix', async () => {
    const projectsWithSessions = [
      {
        id: 'p1',
        worktree: '/my/awesome-project',
        sessions: [
          { id: 's1', title: 'Task 1' }
        ]
      }
    ];

    const choices = viewer.formatForSelection(projectsWithSessions);
    expect(choices).toHaveLength(2); // Separator + 1 choice
    expect(choices[1].name).toContain('awesome-project');
    expect(choices[1].name).toContain('Task 1');
    expect(choices[1].value.id).toBe('s1');
    expect(choices[1].value.directory).toBe('/my/awesome-project');
  });
});
