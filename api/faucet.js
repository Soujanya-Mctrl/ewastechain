import { createFaucetMiddleware } from '../server/faucet.mjs';

const middleware = createFaucetMiddleware(process.env);

export default async function handler(req, res) {
  req.url = '/api/faucet';
  await middleware(req, res);
}
