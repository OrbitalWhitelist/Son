
export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const signature = request.headers.get("X-Signature-Ed25519");
    const timestamp = request.headers.get("X-Signature-Timestamp");
    const body = await request.text();

    if (!signature || !timestamp) {
      return new Response("Missing signature", { status: 401 });
    }

    const isValid = await verifySignature(
      env.DISCORD_PUBLIC_KEY,
      signature,
      timestamp + body
    );

    if (!isValid) {
      return new Response("Invalid signature", { status: 401 });
    }

    const interaction = JSON.parse(body);

    if (interaction.type === 1) {
      return Response.json({ type: 1 });
    }

    if (interaction.type === 2) {
      const commandName = interaction.data.name;

      if (commandName === "ping") {
        return Response.json({
          type: 4,
          data: { content: "🏓 Pong!" }
        });
      }

      if (commandName === "hello") {
        return Response.json({
          type: 4,
          data: { content: "Hello! This is a response from Cloudflare Workers." }
        });
      }

      if (commandName === "userinfo") {
        const user = interaction.member ? interaction.member.user : interaction.user;
        return Response.json({
          type: 4,
          data: { 
            content: `Your username is: **${user.username}**\nYour ID is: \`${user.id}\`` 
          }
        });
      }

      return Response.json({
        type: 4,
        data: { content: `I don't know the command: /${commandName}` }
      });
    }

    return Response.json({ type: 4, data: { content: "Unknown interaction type" } });
  }
};

async function verifySignature(publicKey, signature, message) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    hexToUint8Array(publicKey),
    { name: "Ed25519", namedCurve: "Ed25519" },
    false,
    ["verify"]
  );
  return crypto.subtle.verify(
    "Ed25519",
    key,
    hexToUint8Array(signature),
    encoder.encode(message)
  );
}

function hexToUint8Array(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substr(i, 2), 16);
  }
  return bytes;
}
