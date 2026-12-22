// Private SQLite-backed document storage. No R2 subscription or paid binding.
const CHUNK_BYTES = 256 * 1024;
export const DOCUMENT_BUDGET_BYTES = 500 * 1024 * 1024;

export class DocumentLimitError extends Error {}

export class SQLiteDocuments {
  constructor(storage, budget = DOCUMENT_BUDGET_BYTES) {
    this.storage = storage;
    this.budget = budget;
    storage.sql.exec('CREATE TABLE IF NOT EXISTS portal_files (key TEXT PRIMARY KEY, byte_size INTEGER NOT NULL CHECK(byte_size >= 0))');
    storage.sql.exec('CREATE TABLE IF NOT EXISTS portal_file_parts (key TEXT NOT NULL, part INTEGER NOT NULL, body BLOB NOT NULL, PRIMARY KEY(key,part))');
  }

  async put(key, data) {
    const bytes = new Uint8Array(data);
    this.storage.transactionSync(() => {
      const used = this.storage.sql.exec('SELECT COALESCE(SUM(byte_size),0) AS bytes FROM portal_files WHERE key <> ?',key).toArray()[0].bytes;
      if (used + bytes.byteLength > this.budget) throw new DocumentLimitError('Document storage is full. The portal will not upgrade to a paid plan.');
      this.storage.sql.exec('DELETE FROM portal_file_parts WHERE key = ?',key);
      this.storage.sql.exec('INSERT INTO portal_files (key,byte_size) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET byte_size=excluded.byte_size',key,bytes.byteLength);
      for (let offset=0,part=0;offset<bytes.byteLength;offset+=CHUNK_BYTES,part++) {
        const chunk=bytes.slice(offset,offset+CHUNK_BYTES);
        this.storage.sql.exec('INSERT INTO portal_file_parts (key,part,body) VALUES (?,?,?)',key,part,chunk.buffer);
      }
    });
  }

  async get(key) {
    const metadata=this.storage.sql.exec('SELECT byte_size FROM portal_files WHERE key = ?',key).toArray()[0];
    if (!metadata) return null;
    const sql=this.storage.sql;
    let part=0,remaining=metadata.byte_size;
    return {body:new ReadableStream({pull(controller){
      if (!remaining) {controller.close();return;}
      const row=sql.exec('SELECT body FROM portal_file_parts WHERE key = ? AND part = ?',key,part++).toArray()[0];
      if (!row) {controller.error(new Error('Document storage is incomplete'));return;}
      const chunk=new Uint8Array(row.body);
      remaining-=chunk.byteLength;
      controller.enqueue(chunk);
    }})};
  }

  async delete(key) {
    this.storage.transactionSync(()=>{
      this.storage.sql.exec('DELETE FROM portal_file_parts WHERE key = ?',key);
      this.storage.sql.exec('DELETE FROM portal_files WHERE key = ?',key);
    });
  }
}
