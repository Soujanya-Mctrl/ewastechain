import { createVotesMiddleware } from '../server/faucet.mjs';

const dataDir = process.env.VERCEL ? '/tmp/ewastechain' : process.cwd();
const middleware = createVotesMiddleware(process.env, dataDir);

export default async function handler(req, res) {
  req.url = '/api/votes';
  await middleware(req, res);
}
