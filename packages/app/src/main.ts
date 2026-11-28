function show(id: string, value: boolean): void {
  const el = document.getElementById(id);
  if (el) {
    el.textContent = String(value);
    el.dataset['value'] = String(value);
  }
}

show('coi', globalThis.crossOriginIsolated);
show('sab', typeof SharedArrayBuffer !== 'undefined');
