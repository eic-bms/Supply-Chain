import api from './index.js';
import { SQLiteDocuments } from './documents.js';

// SQLite Durable Objects have a separate CPU allowance on Workers Free.
// Keep the existing password KDF and API authorization inside this private binding.
export class PortalBackend {
  constructor(ctx,env) {
    this.env={...env,FILES:new SQLiteDocuments(ctx.storage)};
  }
  fetch(request) {return api.fetch(request,this.env);}
}

export default {
  fetch(request,env) {
    const path=new URL(request.url).pathname;
    if (path !== '/api' && !path.startsWith('/api/')) return env.ASSETS.fetch(request);
    return env.PORTAL.getByName('portal').fetch(request);
  },
};
