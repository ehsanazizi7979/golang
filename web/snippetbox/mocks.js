'use strict';

/*
 * internal/models/mocks — chapter 14.5.
 *
 *   type SnippetModel struct{}
 *   func (m *SnippetModel) Get(id int) (*models.Snippet, error) { ... }
 *
 * A mock is a hand-written stand-in for the model, not a generated one. The
 * point of section 14.5 is that the handler only ever calls Get()/Insert(), so
 * a struct that implements those two methods is a complete replacement — and
 * it lets the test choose the *outcome* of each call instead of hoping the
 * database happens to contain a row with id 2.
 *
 * That is also why the compile error on p. 356 matters: the handler wanted a
 * *models.SnippetModel, and *mocks.SnippetModel is a different type. The fix
 * was not a cast but an interface.
 */

const users = require('./users');

/* ------------------------------------------------------------- snippets */

// The one row the mock knows about — the book's snippet, id 1.
const MOCK_SNIPPET = {
  ID: 1,
  Title: 'An old silent pond',
  Content: 'An old silent pond...\nA frog jumps into the pond,\nsplash! Silence again.\n\n– Matsuo Bashō',
  Created: '2022-03-17T10:15:00Z',
  Expires: '2023-03-17T10:15:00Z',
};

const SnippetModel = {
  /*
   *     func (m *SnippetModel) Get(id int) (*models.Snippet, error) {
   *         switch id {
   *         case 1:
   *             return &models.Snippet{ ... }, nil
   *         default:
   *             return nil, models.ErrNoRecord
   *         }
   *     }
   *
   * Returns a Go-style (value, error) pair. Chapter 13 established the tuple
   * convention; here it is what makes the "Non-existent ID" sub-test trivial.
   */
  Get(id) {
    if (id === 1) return [MOCK_SNIPPET, null];
    return [null, users.ErrNoRecord];
  },
};

/* ---------------------------------------------------------------- users */

/*
 *     func (m *UserModel) Insert(name, email, password string) error {
 *         switch email {
 *         case "dupe@example.com":
 *             return models.ErrDuplicateEmail
 *         default:
 *             return nil
 *         }
 *     }
 *
 * Everything except the duplicate address succeeds, so TestUserSignup can
 * test validation without also testing persistence.
 */
const UserModel = {
  Insert(name, email, password) {
    if (email === 'dupe@example.com') {
      return [users.ErrDuplicateEmail];
    }
    return [null];
  },
};

/* -------------------------------------------------- the 14.7 test table */

/*
 * The integration test's database, after setup.sql has run — which inserts
 * exactly one row, Alice, with id 1. TestUserModelExists asks about 1, 0 and
 * 2: true, false, false. The "2" case is the interesting one, because 2 is a
 * plausible-looking id that simply is not there.
 */
function newTestDB() {
  const rows = [
    { id: 1, name: 'Alice Jones', email: 'alice@example.com' },
  ];
  return {
    rows,
    byID(id) { return rows.find((r) => r.id === id) || null; },
    count() { return rows.length; },
    close() {},
  };
}

module.exports = { SnippetModel, UserModel, MOCK_SNIPPET, newTestDB };
