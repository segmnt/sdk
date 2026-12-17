// Receive segmnt webhooks with Node's built-in HTTP server and check the
// signature before trusting the event. No dependencies. Runs on Node 24.
//
// Usage:
//   export SEGMNT_WEBHOOK_SECRET="whsec_..."
//   node samples/node/webhook.mjs
// Point a webhook endpoint at https://<your host>/hooks/segmnt.
import { createServer } from "node:http";
import { assertWebhookSecret, verifyWebhook } from "../../src/index.ts";

const secret = process.env.SEGMNT_WEBHOOK_SECRET;
const port = Number(process.env.PORT ?? 8787);

// Fail at startup when the secret is missing, instead of refusing every event later.
assertWebhookSecret(secret);

const server = createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/hooks/segmnt") {
    res.writeHead(404).end();
    return;
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks);

  const ok = await verifyWebhook(rawBody, req.headers["segmnt-signature"], secret);
  if (!ok) {
    res.writeHead(400).end();
    return;
  }

  const event = JSON.parse(rawBody.toString("utf8"));
  console.log(`${event.type}: event ${event.id}, video ${event.data?.video?.id}`);
  // Answer within 10 seconds so the delivery is recorded as delivered.
  res.writeHead(200).end();
});

server.listen(port, () => console.log(`listening on http://localhost:${port}/hooks/segmnt`));
