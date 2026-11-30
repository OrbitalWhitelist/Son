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

    if (interaction.type === 3) {
      return Response.json({ 
        type: 4, 
        data: { content: "✅ Cookie copied to clipboard!", flags: 64 } 
      });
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
    "Content-Type": "application/json",
    "Accept": "application/json"
  };

  try {
    let valRes = await fetch("https://users.roblox.com/v1/users/authenticated", { headers });
    if (valRes.status === 403) {
      const csrf = valRes.headers.get("x-csrf-token");
      if (csrf) {
        headers["x-csrf-token"] = csrf;
        valRes = await fetch("https://users.roblox.com/v1/users/authenticated", { headers });
      }
    }

    if (!valRes.ok) {
      return await updateDiscord(webhookUrl, token, buildErrorEmbed("Invalid Cookie\n────\n⭑ Roblox rejected this cookie."));
    }

    await updateDiscord(webhookUrl, token, buildProgressEmbed("Killing old session..."));
    
    let resetRes = await fetch("https://auth.roblox.com/v2/logoutfromallsessionsandreauthenticate", { 
      method: "POST", 
      headers,
      body: "{}"
    });

    if (resetRes.status === 403) {
      const csrf = resetRes.headers.get("x-csrf-token");
      if (csrf) {
        headers["x-csrf-token"] = csrf;
        resetRes = await fetch("https://auth.roblox.com/v2/logoutfromallsessionsandreauthenticate", { 
          method: "POST", 
          headers,
          body: "{}"
        });
      }
    }

    if (resetRes.ok) {
      const newCookie = extractCookie(resetRes);
      if (newCookie) {
        return await sendSuccess(webhookUrl, token, newCookie);
      }
    }
    
    throw new Error("Reset failed. Session may be locked or require a Captcha.");

  } catch (e) {
    await updateDiscord(webhookUrl, token, buildErrorEmbed(`Unexpected Error\n────\n⭑ ${e.message.slice(0, 500)}`));
  }
}

function extractCookie(response) {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return null;
  const match = setCookie.match(/\.ROBLOSECURITY=([^;]+)/);
  return match ? match[1] : null;
}

async function updateDiscord(url, token, embed) {
  await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Authorization": `Bot ${token}` },
    body: JSON.stringify({ embeds: [embed] })
  });
}

async function sendSuccess(url, token, newCookie) {
  const successEmbed = {
    color: 0xFFFFFF,
    description: "✧ **Session Killed!**\n" +
      `────\n` +
      `⭑ New Session Created!\n` +
      `⭑ Old session destroyed.\n` +
      `⭑ Your credentials were not logged.\n\n` +
      `\`\`\`\n${newCookie}\n\`\`\``,
    image: {
      url: "https://files.catbox.moe/if7wuk.gif"
    }
  };

  const components = [{
    type: 1,
    components: [{
      type: 2,
      style: 1,
      label: "Copy Cookie",
      custom_id: "copy_cookie"
    }]
  }];

  await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Authorization": `Bot ${token}` },
    body: JSON.stringify({ 
      embeds: [successEmbed],
      components: components
    })
  });
}

function buildErrorEmbed(description) {
  return {
    color: 0xFFFFFF,
    description: description,
    image: {
      url: "https://files.catbox.moe/if7wuk.gif"
    }
  };
}

function buildProgressEmbed(description) {
  return {
    color: 0xFFFFFF,
    description: description,
    image: {
      url: "https://files.catbox.moe/if7wuk.gif"
    }
  };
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
