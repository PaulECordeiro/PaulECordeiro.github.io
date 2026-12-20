const header = document.querySelector(".site-header");
const menuToggle = document.querySelector(".menu-toggle");
const mobileNav = document.querySelector("#mobile-nav");
const filters = document.querySelectorAll(".filter");
const galleryItems = [...document.querySelectorAll(".gallery-item")];
const lightbox = document.querySelector("#lightbox");
const lightboxImage = document.querySelector("#lightbox-image");
const lightboxCaption = document.querySelector("#lightbox-caption");
const form = document.querySelector("#enquiry-form");
const formStatus = document.querySelector("#form-status");

let activeGallery = galleryItems;
let lightboxIndex = 0;

menuToggle?.addEventListener("click", () => {
  const open = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!open));
  mobileNav.hidden = open;
});

mobileNav?.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    mobileNav.hidden = true;
    menuToggle.setAttribute("aria-expanded", "false");
  });
});

filters.forEach((button) => {
  button.addEventListener("click", () => {
    filters.forEach((item) => item.classList.remove("is-active"));
    button.classList.add("is-active");
    const filter = button.dataset.filter;
    galleryItems.forEach((item) => {
      const match = filter === "all" || item.dataset.category === filter;
      item.classList.toggle("is-hidden", !match);
    });
    activeGallery = galleryItems.filter((item) => !item.classList.contains("is-hidden"));
  });
});

function showLightbox(index) {
  const item = activeGallery[index];
  if (!item) return;
  lightboxIndex = index;
  lightboxImage.src = item.dataset.full;
  lightboxImage.alt = item.querySelector("img")?.alt || "";
  lightboxCaption.textContent = item.dataset.caption || "";
  lightbox.hidden = false;
  document.body.style.overflow = "hidden";
}

function closeLightbox() {
  lightbox.hidden = true;
  document.body.style.overflow = "";
}

galleryItems.forEach((item) => {
  item.addEventListener("click", () => {
    activeGallery = galleryItems.filter((entry) => !entry.classList.contains("is-hidden"));
    showLightbox(activeGallery.indexOf(item));
  });
});

document.querySelector(".lightbox-close")?.addEventListener("click", closeLightbox);
document.querySelector(".lightbox-nav.prev")?.addEventListener("click", () => {
  showLightbox((lightboxIndex - 1 + activeGallery.length) % activeGallery.length);
});
document.querySelector(".lightbox-nav.next")?.addEventListener("click", () => {
  showLightbox((lightboxIndex + 1) % activeGallery.length);
});

lightbox?.addEventListener("click", (event) => {
  if (event.target === lightbox) closeLightbox();
});

document.addEventListener("keydown", (event) => {
  if (lightbox.hidden) return;
  if (event.key === "Escape") closeLightbox();
  if (event.key === "ArrowRight") {
    showLightbox((lightboxIndex + 1) % activeGallery.length);
  }
  if (event.key === "ArrowLeft") {
    showLightbox((lightboxIndex - 1 + activeGallery.length) % activeGallery.length);
  }
});

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get("name") || "").trim();
  const phone = String(data.get("phone") || "").trim();
  const email = String(data.get("email") || "").trim();
  const message = String(data.get("message") || "").trim();
  const project = String(data.get("project") || "").trim();
  const suburb = String(data.get("suburb") || "").trim();

  formStatus.classList.remove("is-error");

  if (!name || !phone || !email || !message) {
    formStatus.textContent = "Please complete your name, phone, email and project notes.";
    formStatus.classList.add("is-error");
    return;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    formStatus.textContent = "Please enter a valid email address.";
    formStatus.classList.add("is-error");
    return;
  }

  const enquiry = { name, phone, email, project, suburb, message, sentAt: new Date().toISOString() };
  const existing = JSON.parse(localStorage.getItem("vantage-enquiries") || "[]");
  existing.push(enquiry);
  localStorage.setItem("vantage-enquiries", JSON.stringify(existing));

  const subject = encodeURIComponent(`Vantage Builders enquiry from ${name}`);
  const body = encodeURIComponent(
    `Name: ${name}\nPhone: ${phone}\nEmail: ${email}\nProject: ${project}\nSuburb: ${suburb}\n\n${message}`
  );
  window.location.href = `mailto:hello@vantagebuilders.com.au?subject=${subject}&body=${body}`;

  form.reset();
  formStatus.textContent = "Thank you. Your enquiry is ready to send, and we will be in touch shortly.";
});

const revealTargets = document.querySelectorAll(
  ".section-intro, .capability-grid article, .residence, .room-card, .gallery-item, .film-card, .tour-embed, .process-list li, .contact-form, .craft-layout"
);

revealTargets.forEach((el) => el.classList.add("reveal"));

const observer = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  },
  { threshold: 0.12 }
);

revealTargets.forEach((el) => observer.observe(el));

window.addEventListener("scroll", () => {
  header?.classList.toggle("is-scrolled", window.scrollY > 12);
});
