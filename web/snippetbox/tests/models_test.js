'use strict';

/*
 * internal/models/users_test.js — chapter 14.7.
 *
 *   func TestUserModelExists(t *testing.T) {
 *       if testing.Short() {
 *           t.Skip("models: skipping integration test")
 *       }
 *       ...
 *   }
 *
 * This is the integration test: it needs a real test database, so it is slow
 * (the book measures 1.023 s) and it is the one you skip with -short.
 */

const assert = require('../assertpkg');
const mocks = require('../mocks');
const views = require('../snippetviews');

/*
 * setup.sql inserts Alice (id 1) and Bob (id 2); teardown.sql deletes them
 * again. newTestDB() runs setup, t.Cleanup() runs teardown and closes the
 * connection — which is why every sub-test starts from the same two rows.
 */
function newTestDB(t) {
  const db = mocks.newTestDB();       // setup.sql
  t.Cleanup(() => {
    db.rows.length = 0;               // teardown.sql
    db.close();                       // db.Close()
  });
  return db;
}

function TestUserModelExists(t, opts) {
  if (opts && opts.short) {
    t.Skip('models: skipping integration test');
  }

  const db = newTestDB(t);

  const tests = [
    { name: 'Valid ID', id: 1, want: true },
    { name: 'Zero ID', id: 0, want: false },
    { name: 'Non-existent ID', id: 2, want: false },
  ];

  for (const tt of tests) {
    t.Run(tt.name, (sub) => {
      const [exists, err] = views.userModelExists(db, tt.id);
      assert.NilError(sub, err);
      assert.Equal(sub, exists, tt.want);
    });
  }
}

module.exports = { name: 'TestUserModelExists', fn: TestUserModelExists, file: 'users_test.go' };
