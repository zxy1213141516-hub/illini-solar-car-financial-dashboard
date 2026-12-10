import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
// Execute the actual migrations and SQL; batch either commits all or rolls back.
export class D1 {
  constructor() {
    this.sql = new DatabaseSync(":memory:");
    for (const name of readdirSync(new URL("../../drizzle", import.meta.url)).filter(x => x.endsWith(".sql")).sort()) {
      this.sql.exec(readFileSync(new URL("../../drizzle/" + name, import.meta.url), "utf8"));
    }
  }
  prepare(sql) {
    const db = this.sql;
    return { args: [], bind(...args) { this.args = args; return this; },
      async first() { return db.prepare(sql).get(...this.args) || null; },
      async all() { return { success: true, results: db.prepare(sql).all(...this.args) }; },
      run() { return { meta: { changes: Number(db.prepare(sql).run(...this.args).changes) } }; } };
  }
  async batch(statements) {
    this.sql.exec("BEGIN");
    try { const result = statements.map(x => x.run()); this.sql.exec("COMMIT"); return result; }
    catch (error) { this.sql.exec("ROLLBACK"); throw error; }
  }
}
