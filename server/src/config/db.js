import dns from 'node:dns';
import mongoose from 'mongoose';

const TRIES = 5;
const WAIT_MS = 5000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// No answer from the database, or its address could not be looked up. A wrong password or a bad
// URL is not a network problem, so those still fail at once.
const isNetworkError = (e) =>
  e?.name === 'MongooseServerSelectionError' ||
  e?.name === 'MongoNetworkError' ||
  ['ETIMEOUT', 'ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'ESERVFAIL', 'EAI_AGAIN'].includes(e?.code);

// A short network drop while starting should not stop the server: try a few times, then give up.
async function connectWithRetry(mongoUrl) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await mongoose.connect(mongoUrl);
      return;
    } catch (e) {
      if (attempt >= TRIES || !isNetworkError(e)) throw e;
      console.warn(`MongoDB not reachable (try ${attempt} of ${TRIES}): ${e.message}. Trying again in ${WAIT_MS / 1000}s…`);
      await mongoose.disconnect().catch(() => undefined);
      await sleep(WAIT_MS);
    }
  }
}

export async function connectDB() {
  const mongoUrl = process.env.MONGO_URL;
  if (!mongoUrl) {
    throw new Error('MONGO_URL environment variable is not defined');
  }
  // Node on Windows sometimes ignores the system DNS and falls back to 127.0.0.1, which
  // breaks the SRV lookup mongodb+srv:// needs (querySrv ECONNREFUSED). Only then, use public resolvers.
  if (mongoUrl.startsWith('mongodb+srv://') && dns.getServers().every((s) => s === '127.0.0.1' || s === '::1')) {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  }
  await connectWithRetry(mongoUrl);
  console.log('MongoDB connected successfully');
}
