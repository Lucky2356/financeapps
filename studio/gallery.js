const toggles = [...document.querySelectorAll(".toggle button")];
toggles.forEach(
  (b, i) =>
    (b.onclick = () => {
      toggles.forEach((other, idx) =>
        other.setAttribute("aria-pressed", String(i === idx)),
      );
      document.querySelector("section").classList.toggle("mobile", !!i);
      for (let shot of document.querySelectorAll(".photo img")) {
        shot.src =
          "media/" + shot.dataset.name + (i ? "-mobile.webp" : "-wide.webp");
      }
    }),
);
