export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
    const signature = request.headers.get("X-Signature-Ed25519");
    const timestamp = request.headers.get("X-Signature-Timestamp");
    const body = await request.text();
    if (!signature || !timestamp) return new Response("Missing signature", { status: 401 });
    const isValid = await verifySignature(env.DISCORD_PUBLIC_KEY, signature, timestamp + body);
    if (!isValid) return new Response("Invalid signature", { status: 401 });

    const interaction = JSON.parse(body);

    if (interaction.type === 1) return Response.json({ type: 1 });

    if (interaction.type === 2) {
      if (interaction.data.name === "reset") {
        const rawCookie = interaction.data.options.find(o => o.name === "cookie").value;
        const deferredResponse = Response.json({ type: 5, data: { flags: 64 } });
        ctx.waitUntil(handleReset(interaction, rawCookie, env));
        return deferredResponse;
      }
      return Response.json({ type: 4, data: { content: `Unknown command` } });
    }
    return Response.json({ type: 4, data: { content: "Unknown" } });
  }
};

async function handleReset(interaction, rawCookie, env) {
  const token = env.DISCORD_TOKEN;
  const webhookUrl = `https://discord.com/api/v10/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`;

  const headers = {
    "Cookie": `.ROBLOSECURITY=${rawCookie}`,
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Content-Type": "application/json"
  };

  try {
    const valRes = await fetch("https://users.roblox.com/v1/users/authenticated", { headers });
    if (!valRes.ok) {
      return await updateDiscord(webhookUrl, token, "Invalid Cookie", "Roblox rejected this cookie.", 0xed4245);
    }

    await updateDiscord(webhookUrl, token, "Resetting session...", "Killing all sessions and reauthenticating.", 0xfee75c);

    const resetRes = await fetch("https://auth.roblox.com/v2/logoutfromallsessionsandreauthenticate", { 
      method: "POST", 
      headers 
    });
    
    if (resetRes.status === 403) {
      const csrf = resetRes.headers.get("x-csrf-token");
      if (csrf) {
        headers["x-csrf-token"] = csrf;
        const retryRes = await fetch("https://auth.roblox.com/v2/logoutfromallsessionsandreauthenticate", { 
          method: "POST", 
          headers 
        });
        const newCookie = extractCookie(retryRes);
        if (newCookie) return await sendSuccess(webhookUrl, token, newCookie);
      }
    } else {
      const newCookie = extractCookie(resetRes);
      if (newCookie) return await sendSuccess(webhookUrl, token, newCookie);
    }

    throw new Error("Failed to get new cookie from Roblox. The session may be locked or require a Captcha.");

  } catch (e) {
    await updateDiscord(webhookUrl, token, "Error Details", `\`\`\`\n${e.message.slice(0, 1500)}\n\`\`\``, 0xed4245);
  }
}

function extractCookie(response) {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return null;
  const match = setCookie.match(/\.ROBLOSECURITY=([^;]+)/);
  return match ? match[1] : null;
}

async function updateDiscord(url, token, title, desc, color) {
  await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Authorization": `Bot ${token}` },
    body: JSON.stringify({ embeds: [{ title, description: desc, color }] })
  });
}

async function sendSuccess(url, token, newCookie) {
  await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Authorization": `Bot ${token}` },
    body: JSON.stringify({
      embeds: [{
        title: "✧ Session Killed!",
        description: `⭑ New Session Created!\n⭑ All old sessions destroyed.\n\`\`\`\n${newCookie}\n\`\`\``,
        color: 0x57f287
      }]
    })
  });
}

async function verifySignature(publicKey, signature, message) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", hexToUint8Array(publicKey), { name: "Ed25519", namedCurve: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify("Ed25519", key, hexToUint8Array(signature), encoder.encode(message));
}

function hexToUint8Array(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) bytes[i / 2] = parseInt(hex.substr(i, 2), 16);
  return bytes;
}
