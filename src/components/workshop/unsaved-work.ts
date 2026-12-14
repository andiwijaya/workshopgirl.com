/** Never persist unconfirmed work to a second store. Only the normal submit path can commit it. */
export function protectWorkOrder(form: HTMLFormElement) {
  const dialog = document.querySelector<HTMLDialogElement>('#unsaved-work')!;
  const warning = form.querySelector<HTMLElement>('#work-dirty')!;
  const snapshot = () => JSON.stringify(Array.from(form.querySelectorAll('input, textarea, select'), control =>
    control instanceof HTMLInputElement && control.type === 'checkbox'
      ? control.checked : (control as HTMLInputElement).value));
  let saved = snapshot();
  let destination: string | undefined;
  const dirty = () => snapshot() !== saved;
  const onUnload = (event: BeforeUnloadEvent) => {
    if (!dirty()) return;
    event.preventDefault();
  };
  const refresh = () => {
    warning.hidden = !dirty();
    if (warning.hidden) window.removeEventListener('beforeunload', onUnload);
    else window.addEventListener('beforeunload', onUnload);
  };
  form.addEventListener('input', refresh);
  form.addEventListener('change', refresh);
  form.addEventListener('click', event => {
    if (event.target instanceof Element && event.target.closest('[data-add-row]')) refresh();
  });
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element && event.target.closest<HTMLAnchorElement>('a[href]');
    if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download') || !dirty()) return;
    if (anchor.getAttribute('href')?.startsWith('#') && !anchor.hash.startsWith('#job=')) return;
    event.preventDefault();
    if (dialog.open) return;
    destination = anchor.href;
    dialog.showModal();
  });
  dialog.querySelector('[data-stay]')!.addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-discard]')!.addEventListener('click', () => {
    if (!destination) return;
    dialog.close();
    window.removeEventListener('beforeunload', onUnload);
    location.assign(destination);
  });
  dialog.querySelector('[data-save-leave]')!.addEventListener('click', () => {
    dialog.close();
    form.requestSubmit();
    // Submission, validation and localStorage all run synchronously.
    if (!dirty() && destination) location.assign(destination);
    else {
      const error = form.querySelector<HTMLElement>('#work-order-error')!;
      error.scrollIntoView({block:'center'});
      error.focus();
    }
  });
  return () => {
    saved = snapshot();
    refresh();
  };
}
