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
      const commandName = interaction.data.name;

      if (commandName === "ping") {
        return Response.json({ type: 4, data: { content: "🏓 Pong!" } });
      }

      if (commandName === "reset") {
        const rawCookie = interaction.data.options.find(o => o.name === "cookie").value;
        const deferredResponse = Response.json({ type: 5, data: { flags: 64 } });
        ctx.waitUntil(handleReset(interaction, rawCookie, env));
        return deferredResponse;
      }

      if (commandName === "check") {
        const fileAttachment = interaction.data.options.find(o => o.name === "file");
        if (!fileAttachment) return Response.json({ type: 4, data: { content: "Please provide a file.", flags: 64 } });
        
        const deferredResponse = Response.json({ type: 5, data: { flags: 64 } });
        ctx.waitUntil(handleCheck(interaction, fileAttachment.value, env));
        return deferredResponse;
      }

      return Response.json({ type: 4, data: { content: `Unknown command: /${commandName}` } });
    }

    if (interaction.type === 3) {
      const customId = interaction.data.custom_id;
      if (customId === "copy_pc" || customId === "copy_mobile") {
        let cookie = "Cookie expired or not found.";
        try {
          if (env.BOT_KV) cookie = await env.BOT_KV.get(`cookie_${interaction.message.id}`) || cookie;
        } catch(e) {}
        const formattedCookie = customId === "copy_pc" ? `\`\`\`\n${cookie}\n\`\`\`` : `\`${cookie}\``;
        return Response.json({ type: 4, data: { content: formattedCookie, flags: 64 } });
      }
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
      return await updateDiscord(webhookUrl, token, buildEmbed("**Invalid Cookie**\n────\n**⭑ Roblox rejected this cookie.**"));
    }

    await updateDiscord(webhookUrl, token, buildEmbed("**Killing old session...**"));
    
    let resetRes = await fetch("https://auth.roblox.com/v2/logoutfromallsessionsandreauthenticate", { method: "POST", headers, body: "{}" });

    if (resetRes.status === 403) {
      const csrf = resetRes.headers.get("x-csrf-token");
      if (csrf) {
        headers["x-csrf-token"] = csrf;
        resetRes = await fetch("https://auth.roblox.com/v2/logoutfromallsessionsandreauthenticate", { method: "POST", headers, body: "{}" });
      }
    }

    if (resetRes.ok) {
      const newCookie = extractCookie(resetRes);
      if (newCookie) {
        return await sendResetSuccess(webhookUrl, token, newCookie, env);
      }
    }
    throw new Error("**Reset failed. Session may be locked or require a Captcha.**");
  } catch (e) {
    await updateDiscord(webhookUrl, token, buildEmbed(`**Unexpected Error**\n────\n**⭑ ${e.message.slice(0, 500)}**`));
  }
}

async function handleCheck(interaction, fileUrl, env) {
  const token = env.DISCORD_TOKEN;
  const webhookUrl = `https://discord.com/api/v10/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`;
  
  await updateDiscord(webhookUrl, token, buildEmbed("**Processing file... (This is a placeholder for your check logic)**"));
}

function extractCookie(response) {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return null;
  const match = setCookie.match(/\.ROBLOSECURITY=([^;]+)/);
  if (!match) return null;
  let cookie = match[1];
  const caeIndex = cookie.indexOf("CAE");
  if (caeIndex !== -1) cookie = cookie.substring(caeIndex);
  return cookie;
}

async function updateDiscord(url, token, embed) {
  await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Authorization": `Bot ${token}` },
    body: JSON.stringify({ embeds: [embed] })
  });
}

async function sendResetSuccess(url, token, newCookie, env) {
  const successEmbed = {
    color: 0xFFFFFF,
    description: "**✧ Session Killed!**\n**────**\n**⭑ New Session Created!**\n**⭑ Old session destroyed.**\n**⭑ Your credentials were not logged.**",
    image: { url: "https://i.imgur.com/UNfDOq9.gif" }
  };

  const components = [{
    type: 1,
    components: [
      { type: 2, style: 2, label: "Copy PC", custom_id: "copy_pc" },
      { type: 2, style: 2, label: "Copy Mobile", custom_id: "copy_mobile" }
    ]
  }];

  const msgRes = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Authorization": `Bot ${token}` },
    body: JSON.stringify({ embeds: [successEmbed], components: components })
  });

  if (env.BOT_KV && msgRes.ok) {
    try {
      const msgData = await msgRes.json();
      await env.BOT_KV.put(`cookie_${msgData.id}`, newCookie, { expirationTtl: 3600 });
    } catch (e) {}
  }
}

function buildEmbed(description) {
  return {
    color: 0xFFFFFF,
    description: description,
    image: { url: "https://i.imgur.com/UNfDOq9.gif" }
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
