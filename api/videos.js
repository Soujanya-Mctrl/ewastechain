import { createVideosMiddleware } from '../server/faucet.mjs';

const middleware = createVideosMiddleware(process.env);

export default async function handler(req, res) {
  req.url = '/api/videos';
  await middleware(req, res);
}
