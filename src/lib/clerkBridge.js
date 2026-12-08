let clerkSignOutFn = null;

export function setClerkSignOutHandler(fn) {
  clerkSignOutFn = typeof fn === 'function' ? fn : null;
}

export async function invokeClerkSignOut() {
  if (typeof clerkSignOutFn === 'function') {
    await clerkSignOutFn();
  }
}
