import { ethers } from 'https://cdn.jsdelivr.net/npm/ethers@6.11.0/dist/ethers.min.js';

// ─── Config ───────────────────────────────────────────────────────────────────
const BRIDGE_URL  = import.meta.env?.VITE_BRIDGE_URL  || 'http://localhost:4000';
const SIGNAL_URL  = import.meta.env?.VITE_SIGNAL_URL  || 'ws://localhost:8888';
const PMT_CHAIN = {
  chainId:     290290,
  chainIdHex:  '0x46DD2',
  name:        'PMT Chain',
  rpc:         'https://node1-ipm.dweb3.wtf',
  currency:    { name: 'PMT', symbol: 'PMT', decimals: 18 },
  explorer:    'https://scan.dweb3.wtf',
};

// ─── Pixel Streaming setup ────────────────────────────────────────────────────
let pixelStreaming = null;
let wsClient       = null;

function initPixelStreaming() {
  const video = document.getElementById('ue5-video');
  setLoading('Connecting to game server…', 20);

  // Use Epic's official PS frontend if loaded
  if (window.PixelStreamingApplicationReady) {
    const Config = new window.Config({
      useUrlParams: true,
      initialSettings: {
        AutoConnect: true,
        AutoPlayVideo: true,
        StartVideoMuted: true,
        WaitForStreamer: true,
        SignallingServerAddress: SIGNAL_URL,
      },
    });
    pixelStreaming = new window.PixelStreaming(Config);
    pixelStreaming.addEventListener('playStream', () => {
      setLoading('Starting…', 95);
      setTimeout(() => document.getElementById('loading').style.display = 'none', 800);
    });
    pixelStreaming.addEventListener('statsReceived', (stats) => {
      const el = document.getElementById('stream-quality');
      if (el && stats.inboundVideoStats) {
        const fps  = Math.round(stats.inboundVideoStats.framesPerSecond || 0);
        const kbps = Math.round((stats.inboundVideoStats.bitrate || 0) / 1000);
        el.textContent = `${fps}fps · ${kbps}kbps`;
      }
    });
  } else {
    // Fallback: just show a placeholder message
    setLoading('UE5 stream requires a running Pixel Streaming server.', 100);
    document.getElementById('loading').innerHTML = `
      <h1 style="color:#8877ee">PMT Chain Metaverse</h1>
      <p style="color:rgba(150,140,200,0.7);margin:12px 0 0">
        Start the UE5 Pixel Streaming server to connect.<br/>
        See README.md for setup instructions.
      </p>`;
  }
}

// ─── Bridge WebSocket for real-time events ────────────────────────────────────
function connectBridgeWS() {
  try {
    wsClient = new WebSocket(BRIDGE_URL.replace('http', 'ws') + '/ws');
    wsClient.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      handleBridgeEvent(msg);
    };
    wsClient.onclose = () => setTimeout(connectBridgeWS, 3000);
  } catch { setTimeout(connectBridgeWS, 3000); }
}

function handleBridgeEvent(msg) {
  if (msg.type === 'block') {
    const el = document.getElementById('hud-block');
    if (el) el.textContent = 'Block #' + Number(msg.number).toLocaleString();
  }
  if (msg.type === 'parcel_minted') {
    const el = document.getElementById('hud-parcels');
    if (el) {
      const cur = parseInt(el.textContent) || 0;
      el.textContent = `${cur + 1} / 2048 parcels`;
    }
  }
}

// ─── Load world stats ─────────────────────────────────────────────────────────
async function loadWorldStats() {
  try {
    const res  = await fetch(`${BRIDGE_URL}/world/chain`);
    const data = await res.json();
    document.getElementById('hud-block').textContent = 'Block #' + Number(data.block).toLocaleString();
  } catch { /* silent */ }
  try {
    const res  = await fetch(`${BRIDGE_URL}/world/parcels`);
    const data = await res.json();
    document.getElementById('hud-parcels').textContent = `${data.total} / 2048 parcels`;
  } catch { /* silent */ }
}

// ─── Wallet ───────────────────────────────────────────────────────────────────
let signer = null, provider = null, walletAddress = null;

document.getElementById('btn-connect').addEventListener('click', connectWallet);

async function connectWallet() {
  const btn = document.getElementById('btn-connect');
  if (!window.ethereum) return alert('Please install MetaMask');
  try {
    btn.textContent = 'Connecting…';
    await window.ethereum.request({ method: 'eth_requestAccounts' });

    const chainId = parseInt(await window.ethereum.request({ method: 'eth_chainId' }), 16);
    if (chainId !== PMT_CHAIN.chainId) {
      try {
        await window.ethereum.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: PMT_CHAIN.chainIdHex }] });
      } catch (e) {
        if (e.code === 4902) {
          await window.ethereum.request({ method: 'wallet_addEthereumChain', params: [{
            chainId: PMT_CHAIN.chainIdHex, chainName: PMT_CHAIN.name,
            rpcUrls: [PMT_CHAIN.rpc], nativeCurrency: PMT_CHAIN.currency,
            blockExplorerUrls: [PMT_CHAIN.explorer],
          }]});
        }
      }
    }

    provider      = new ethers.BrowserProvider(window.ethereum);
    signer        = await provider.getSigner();
    walletAddress = await signer.getAddress();
    const balance = await provider.getBalance(walletAddress);

    document.getElementById('hud-addr').textContent    = walletAddress.slice(0,6) + '…' + walletAddress.slice(-4);
    document.getElementById('hud-balance').textContent = parseFloat(ethers.formatEther(balance)).toFixed(3) + ' PMT';
    document.getElementById('hud-addr').style.display    = 'block';
    document.getElementById('hud-balance').style.display = 'block';
    document.getElementById('btn-connect').style.display = 'none';
    document.getElementById('btn-mint-parcel').style.display = 'block';
    document.getElementById('btn-mint-avatar').style.display = 'block';

    // Tell UE5 which wallet is connected (so it can highlight owned parcels)
    if (pixelStreaming) {
      pixelStreaming.emitUIInteraction({ type: 'wallet_connected', address: walletAddress });
    }
  } catch (err) {
    btn.textContent = 'Connect Wallet';
    console.error(err);
  }
}

// ─── Transaction modal ────────────────────────────────────────────────────────
let pendingTx = null;

async function requestTx(endpoint, body = {}) {
  const res  = await fetch(`${BRIDGE_URL}/transactions/${endpoint}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.json()).error);
  return res.json();
}

function showTxModal(txData) {
  pendingTx = txData;
  document.getElementById('tx-title').textContent = txData.description.split(' for ')[0] || 'Confirm Transaction';
  document.getElementById('tx-desc').textContent  = txData.description;
  document.getElementById('tx-to').textContent    = txData.to.slice(0, 10) + '…' + txData.to.slice(-8);
  document.getElementById('tx-value').textContent = txData.valueEth + ' PMT';
  document.getElementById('tx-status').textContent = '';
  document.getElementById('tx-modal').classList.add('show');
}

document.getElementById('btn-tx-cancel').addEventListener('click', () => {
  document.getElementById('tx-modal').classList.remove('show');
  pendingTx = null;
});

document.getElementById('btn-tx-confirm').addEventListener('click', async () => {
  if (!signer || !pendingTx) return;
  const btn = document.getElementById('btn-tx-confirm');
  btn.disabled = true; btn.textContent = 'Waiting…';
  try {
    const tx = await signer.sendTransaction({ to: pendingTx.to, data: pendingTx.data, value: BigInt(pendingTx.value) });
    document.getElementById('tx-status').textContent = `Sent: ${tx.hash.slice(0,10)}…`;
    btn.textContent = 'Confirming…';
    await tx.wait();
    document.getElementById('tx-modal').classList.remove('show');
    pendingTx = null;
    // Refresh balance
    const balance = await provider.getBalance(walletAddress);
    document.getElementById('hud-balance').textContent = parseFloat(ethers.formatEther(balance)).toFixed(3) + ' PMT';
  } catch (err) {
    document.getElementById('tx-status').textContent = '❌ ' + err.message.slice(0, 80);
  } finally {
    btn.disabled = false; btn.textContent = 'Sign with MetaMask';
  }
});

// UE5 sends UI interactions for transactions
window.addEventListener('message', (e) => {
  if (e.data?.type === 'ue5_request_tx') showTxModal(e.data.payload);
  if (e.data?.type === 'ue5_zone_change') {
    const el = document.getElementById('hud-zone');
    if (el) el.textContent = e.data.zone;
  }
});

// Mint buttons
document.getElementById('btn-mint-parcel')?.addEventListener('click', async () => {
  // In full integration, the user clicks a parcel in UE5 first.
  // For demo: prompt for coordinates.
  const coords = prompt('Enter parcel coordinates (x,z) e.g. 5,-3:');
  if (!coords) return;
  const [x, z] = coords.split(',').map(Number);
  try {
    const txData = await requestTx('mint-parcel', { x, z });
    showTxModal(txData);
  } catch (err) { alert(err.message); }
});

document.getElementById('btn-mint-avatar')?.addEventListener('click', async () => {
  try {
    const txData = await requestTx('mint-avatar');
    showTxModal(txData);
  } catch (err) { alert(err.message); }
});

// ─── Boot ─────────────────────────────────────────────────────────────────────
function setLoading(msg, pct) {
  document.getElementById('loading-status').textContent = msg;
  document.getElementById('loading-bar').style.width   = pct + '%';
}

setLoading('Loading world data…', 10);
loadWorldStats();
connectBridgeWS();
initPixelStreaming();
