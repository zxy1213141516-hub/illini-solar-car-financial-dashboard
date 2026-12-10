declare namespace Cloudflare {
  interface Env {
    RECORDS_PUBLIC_READ?: string;
    RECORDS_IMPORT_ENABLED?: string;
    RECORDS_SITE_ACCESS_TOKEN?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
    EXPENSES_SYNC_SECRET?: string;
    EXPENSES_READER_IDS?: string;
    EXPENSES_READER_EMAILS?: string;
    EXPENSES_SETUP_EMAILS?: string;
  }
}
