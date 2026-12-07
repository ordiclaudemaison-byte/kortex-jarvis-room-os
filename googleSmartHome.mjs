import crypto from 'node:crypto';

// Jarvis se présente à Google comme une poignée d'"interrupteurs" Smart Home.
// "Allumer" un interrupteur = déclencher la commande Jarvis fixe associée.
export const SMARTHOME_DEVICES = [
  { id: 'jarvis-bonjour', name: 'Jarvis Bonjour', cmd: 'bonjour' },
  { id: 'jarvis-studio', name: 'Jarvis Studio', cmd: 'ouvre le saas' },
  { id: 'jarvis-accueil', name: 'Jarvis Accueil', cmd: 'reviens a jarvis' },
  { id: 'jarvis-gaming', name: 'Jarvis Gaming', cmd: 'mode gaming' },
  { id: 'jarvis-reveil', name: 'Jarvis Reveil', cmd: 'reveil boulot' },
  { id: 'jarvis-stop', name: 'Jarvis Stop', cmd: 'stop' },
];

function deriveSecret(clientSecret, label) {
  return crypto.createHmac('sha256', clientSecret).update(label).digest('hex');
}

export function createGoogleSmartHomeAuth(clientId, clientSecret) {
  const authCode = deriveSecret(clientSecret, 'auth-code');
  const accessToken = deriveSecret(clientSecret, 'access-token');
  const refreshToken = deriveSecret(clientSecret, 'refresh-token');

  function handleAuthorize(url, res) {
    const reqClientId = url.searchParams.get('client_id') || '';
    const redirectUri = url.searchParams.get('redirect_uri') || '';
    const state = url.searchParams.get('state') || '';
    if (reqClientId !== clientId || !redirectUri) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('client_id invalide');
      return;
    }
    const location = `${redirectUri}?code=${authCode}&state=${encodeURIComponent(state)}`;
    res.writeHead(302, { Location: location });
    res.end();
  }

  function handleToken(params, res) {
    const reqClientId = params.get('client_id') || '';
    const reqClientSecret = params.get('client_secret') || '';
    const grantType = params.get('grant_type') || '';
    const code = params.get('code') || '';
    const refresh = params.get('refresh_token') || '';

    const clientOk = reqClientId === clientId && reqClientSecret === clientSecret;
    const grantOk =
      (grantType === 'authorization_code' && code === authCode) ||
      (grantType === 'refresh_token' && refresh === refreshToken);

    if (!clientOk || !grantOk) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid_grant' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        token_type: 'Bearer',
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: 86400,
      })
    );
  }

  function isValidBearer(req) {
    const header = req.headers['authorization'] || '';
    const token = header.replace(/^Bearer\s+/i, '').trim();
    return token === accessToken;
  }

  return { handleAuthorize, handleToken, isValidBearer };
}

export async function handleSmartHomeFulfillment(body, executeCommand) {
  const requestId = body.requestId || crypto.randomUUID();
  const input = (body.inputs || [])[0] || {};

  if (input.intent === 'action.devices.SYNC') {
    return {
      requestId,
      payload: {
        agentUserId: 'gheda-kortex',
        devices: SMARTHOME_DEVICES.map((d) => ({
          id: d.id,
          type: 'action.devices.types.SWITCH',
          traits: ['action.devices.traits.OnOff'],
          name: { name: d.name },
          willReportState: false,
        })),
      },
    };
  }

  if (input.intent === 'action.devices.QUERY') {
    const states = {};
    for (const d of SMARTHOME_DEVICES) {
      states[d.id] = { online: true, on: false };
    }
    return { requestId, payload: { devices: states } };
  }

  if (input.intent === 'action.devices.EXECUTE') {
    const commands = input.payload?.commands || [];
    const results = [];
    for (const command of commands) {
      const ids = command.devices?.map((dv) => dv.id) || [];
      const turningOn = command.execution?.[0]?.params?.on !== false;
      for (const id of ids) {
        const device = SMARTHOME_DEVICES.find((d) => d.id === id);
        if (!device) {
          results.push({ ids: [id], status: 'ERROR', errorCode: 'deviceNotFound' });
          continue;
        }
        if (turningOn) {
          await executeCommand(device.cmd).catch(() => {});
        }
        results.push({ ids: [id], status: 'SUCCESS', states: { online: true, on: turningOn } });
      }
    }
    return { requestId, payload: { commands: results } };
  }

  return { requestId, payload: {} };
}
