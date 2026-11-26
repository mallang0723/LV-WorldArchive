// Presentation only: keep the original launcher's drag/click handlers intact.
export function setLauncherVisible(launcher, visible = true) {
    if (!launcher) return;
    // ON restores the original rules (open window or memory-library tab hides it).
    launcher.hidden = !visible || launcher.getAttribute('aria-expanded') === 'true'
        || launcher.ownerDocument?.documentElement?.dataset.memoryWorldTab === 'on';
    // The original's timer can reset hidden, so OFF also needs a CSS override.
    if (visible) launcher.style.removeProperty('display');
    else launcher.style.setProperty('display', 'none', 'important');
}
