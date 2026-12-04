/**
 * One place where the World Desk, the lens and the globe theatre register what
 * they can do, so voice reaches every feature without importing the UI.
 */
let control = null;

export function setThirdEyeControl(next) {
  control = next;
  return () => {
    if (control === next) control = null;
  };
}

export function getThirdEyeControl() {
  return control;
}
