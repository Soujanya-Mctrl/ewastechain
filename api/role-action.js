import { createOperatorMiddleware } from '../server/faucet.mjs';

const middleware = createOperatorMiddleware(process.env);

export default async function handler(req, res) {
  req.url = '/api/role-action';
  await middleware(req, res);
}
