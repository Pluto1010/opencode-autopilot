module.exports = {
  createOpencodeClient: () => {
    return {
      get: async (path) => {
        if (path === '/project') {
          return [{ id: 'p1', worktree: '/my/project' }];
        }
        if (path === '/session') {
          return [{ id: 's1', projectID: 'p1', title: 'Task 1' }];
        }
        return [];
      },
      event: {
        list: async () => {
          return {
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
            controller: { abort: () => {} }
          };
        }
      }
    };
  }
};
