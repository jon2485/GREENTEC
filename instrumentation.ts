// runs once when the server starts
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { finishCutOrder } = await import('./lib/finishCutOrder');
    const { drainMailQueue } = await import('./lib/mailQueue');
    const err = (what: string) => (e: unknown) => console.error(what, String(e).replace(/\s+/g, ' ').slice(0, 300));
    setTimeout(() => { finishCutOrder(44634).catch(err('[finish order]')); }, 15_000);
    let busy = false; // one round at a time
    setInterval(() => { if (busy) return; busy = true; drainMailQueue().catch(err('[mail] queue')).finally(() => { busy = false; }); }, 60_000).unref();
  }
}
