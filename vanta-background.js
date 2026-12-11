const vantaBackground = document.querySelector("#vanta-background");

if (!(vantaBackground instanceof HTMLElement)) {
  console.error("Could not find the Vanta background element.");
} else if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  if (typeof window.VANTA?.FOG !== "function" || !window.THREE) {
    console.error("Vanta FOG could not start because its scripts did not load.");
  } else {
    window.VANTA.FOG({
      el: vantaBackground,
      THREE: window.THREE,
      baseColor: 0x080a12,
      lowlightColor: 0x17233b,
      midtoneColor: 0x52617f,
      highlightColor: 0xd9e4ff,
      blurFactor: 0.62,
      speed: 0.42,
      zoom: 0.9,
      mouseControls: true,
      touchControls: false,
      gyroControls: false,
      scale: 1,
      scaleMobile: 2,
    });
  }
}
