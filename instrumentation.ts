// runs once when the server starts
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { finishCutOrder } = await import('./lib/finishCutOrder');
    setTimeout(() => { finishCutOrder(44634).catch((e) => console.error('[finish order]', String(e).replace(/\s+/g, ' ').slice(0, 300))); }, 15000);
  }
}
