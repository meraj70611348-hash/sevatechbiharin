const e = React.createElement;
const { useState, useEffect, useRef } = React;

const db = firebase.firestore();

const CATEGORY_META = {
  "Sarkari Job": { text: "💼 Sarkari Job", bg: "bg-blue-100 text-blue-800", linkLabel: "Apply Online" },
  "Certificate & Yojana": { text: "📄 Certificate", bg: "bg-green-100 text-green-800", linkLabel: "Apply Online" },
  "Admit Card": { text: "🎫 Admit Card", bg: "bg-purple-100 text-purple-800", linkLabel: "Download Admit Card" },
  "Result": { text: "📊 Result", bg: "bg-orange-100 text-orange-800", linkLabel: "Check Result" },
  "Certificate Download": { text: "📥 Certificate Download", bg: "bg-teal-100 text-teal-800", linkLabel: "Download Certificate" },
  "Sarkari Yojana": { text: "🏛️ Sarkari Yojana", bg: "bg-yellow-100 text-yellow-800", linkLabel: "Apply Online" },
  "Scholarship": { text: "🎓 Scholarship", bg: "bg-pink-100 text-pink-800", linkLabel: "Apply Online" },
  "Education": { text: "📚 Education", bg: "bg-indigo-100 text-indigo-800", linkLabel: "View Details" }
};

// Categories whose services are open year-round (RTPS-style), so a blank
// Last Date defaults to "Available 24/7" instead of "As per rules".
const ALWAYS_AVAILABLE_CATEGORIES = ["Certificate & Yojana", "Certificate Download", "Sarkari Yojana"];
function getCategoryBadge(cat) {
  return CATEGORY_META[cat] || { text: cat, bg: "bg-gray-100 text-gray-800", linkLabel: "Apply Online" };
}

// Safely try to parse a free-text date like "15 September 2026".
// Returns a Date or null if the text isn't a recognisable date
// (e.g. "Available 24/7", "As per rules").
function parseDateSafe(text) {
  if (!text) return null;
  const d = new Date(text);
  return isNaN(d.getTime()) ? null : d;
}

function isExpired(post) {
  const d = parseDateSafe(post.lastDate);
  if (!d) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return d.getTime() < today.getTime();
}

function isNewPost(post) {
  let ref = null;
  if (post.publishAt && typeof post.publishAt.toDate === "function") {
    ref = post.publishAt.toDate();
  } else if (post.createdAt && typeof post.createdAt.toDate === "function") {
    ref = post.createdAt.toDate();
  } else {
    ref = parseDateSafe(post.date);
  }
  if (!ref) return false;
  const hours = (Date.now() - ref.getTime()) / (1000 * 60 * 60);
  return hours >= 0 && hours <= 48;
}

// Turns a textarea's multi-line text into a clean array of non-empty lines.
function linesToArray(text) {
  return text.trim()
    ? text.trim().split("\n").map((s) => s.trim()).filter(Boolean)
    : [];
}

// Default "How to Apply" steps — pre-filled in the admin form for every
// category so the admin only has to fill in Required Documents per post.
// Admin can still edit/clear this text if a particular post needs different steps.
const DEFAULT_HOW_TO_APPLY = [
  "नीचे दिए गए Apply Online लिंक पर जाएं।",
  "संबंधित सेवा / Service चुनें।",
  "आवेदन फॉर्म में मांगी गई जानकारी भरें।",
  "आवश्यक दस्तावेज़ अपलोड करें।",
  "आवेदन जमा करें।",
  "आवेदन की रसीद/Reference Number सुरक्षित रखें।",
  "आवेदन की स्थिति ऑनलाइन जांचते रहें।"
].join("\n");

// ---- Dynamic categories ----
// Saved in Firestore at settings/categories. Until the admin changes the list,
// these built-in names are used.
const DEFAULT_CATEGORIES = Object.keys(CATEGORY_META);
const FILTER_LABELS = {
  "Sarkari Job": "सरकारी नौकरियां",
  "Admit Card": "एडमिट कार्ड",
  "Result": "रिजल्ट्स",
  "Certificate & Yojana": "सर्टिफिकेट & योजनाएं",
  "Certificate Download": "सर्टिफिकेट डाउनलोड",
  "Sarkari Yojana": "सरकारी योजनाएं",
  "Scholarship": "स्कॉलरशिप",
  "Education": "एजुकेशन"
};

// ---- Dates / scheduling ----
function toMillis(ts) {
  return ts && typeof ts.toMillis === "function" ? ts.toMillis() : 0;
}

// When the post went (or will go) live. A just-added post whose server
// timestamp has not arrived yet counts as "now".
function publishTime(post) {
  return toMillis(post.publishAt) || toMillis(post.createdAt) || Date.now();
}

function isScheduled(post, now) {
  return toMillis(post.publishAt) > now;
}

function formatDate(d) {
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });
}

// Value for <input type="date"> from the Last Date text ("" if not a date).
function toDateInput(text) {
  const d = parseDateSafe(text);
  return d ? toLocalInput(d.getTime()).slice(0, 10) : "";
}

// Value for <input type="datetime-local"> in the admin's own time zone.
function toLocalInput(ms) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

// ---- Thumbnail ----
// The image is shrunk in the browser and stored inside the post document, so
// no Firebase Storage (paid plan) is needed. Every visitor downloads all posts,
// therefore the size is kept small.
const MAX_THUMB_CHARS = 40000; // about 30 KB

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let width = Math.min(800, img.width);
      let quality = 0.82;
      const canvas = document.createElement("canvas");
      for (let attempt = 0; attempt < 12; attempt++) {
        canvas.width = Math.max(1, Math.round(width));
        canvas.height = Math.max(1, Math.round(img.height * width / img.width));
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff"; // transparent PNGs would turn black in JPEG
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL("image/jpeg", quality);
        if (data.length <= MAX_THUMB_CHARS) return resolve(data);
        if (quality > 0.55) quality -= 0.1; else width *= 0.8;
      }
      reject(new Error("too large"));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
    img.src = url;
  });
}

// ---- Rich text ("How to Apply") ----
const ALLOWED_TAGS = ["P", "DIV", "BR", "B", "STRONG", "I", "EM", "U", "OL", "UL", "LI", "A"];

function escapeHtml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Keeps only simple formatting tags and safe links. Used both when saving and
// when showing, so scripts can never reach a visitor's page.
function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(html || "", "text/html");
  const walk = (node) => Array.from(node.childNodes).map((child) => {
    if (child.nodeType === 3) return escapeHtml(child.textContent);
    if (child.nodeType !== 1) return "";
    const tag = child.tagName.toUpperCase();
    if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "TEMPLATE"].includes(tag)) return "";
    const inner = walk(child);
    if (!ALLOWED_TAGS.includes(tag)) return inner;
    const name = tag.toLowerCase();
    if (tag === "BR") return "<br>";
    if (tag === "A") {
      const href = (child.getAttribute("href") || "").trim();
      if (!/^(https?:|mailto:|tel:)/i.test(href)) return inner;
      return `<a href="${escapeHtml(href).replace(/"/g, "&quot;")}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
    }
    return `<${name}>${inner}</${name}>`;
  }).join("");
  return walk(doc.body);
}

// Plain-text lines of the rich text (also saved, so older copies of the site
// still show the steps).
function htmlToLines(html) {
  const spaced = (html || "").replace(/<br\s*\/?>|<\/(p|div|li)>|<(ol|ul)>/gi, "$&\n");
  const doc = new DOMParser().parseFromString(spaced, "text/html");
  return linesToArray(doc.body.textContent || "");
}

function linesToHtml(lines) {
  return lines && lines.length
    ? "<ol>" + lines.map((l) => "<li>" + escapeHtml(l) + "</li>").join("") + "</ol>"
    : "";
}

function RichTextEditor({ value, onChange, labelId }) {
  const ref = useRef(null);

  // Only rewrite the box when the value changed from outside (edit / reset),
  // otherwise the cursor would jump while typing.
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== value) ref.current.innerHTML = value;
  }, [value]);

  const emit = () => onChange(ref.current.innerHTML);
  const run = (command, arg) => {
    ref.current.focus();
    document.execCommand(command, false, arg);
    emit();
  };
  const addLink = () => {
    const url = prompt("लिंक का पता लिखें (पहले text select करें):", "https://");
    if (url && /^https?:\/\//i.test(url)) run("createLink", url);
  };
  const button = (label, title, action) => e("button", {
    key: title, type: "button", title, "aria-label": title,
    onMouseDown: (ev) => ev.preventDefault(), // keep the text selection
    onClick: action,
    className: "focus-ring border rounded px-2 py-1 text-xs font-semibold bg-gray-50 hover:bg-blue-50"
  }, label);

  return e("div", { className: "mt-1 border rounded bg-white" },
    e("div", { className: "flex flex-wrap gap-1 p-1 border-b", role: "toolbar" },
      button(e("b", null, "B"), "Bold", () => run("bold")),
      button(e("i", null, "I"), "Italic", () => run("italic")),
      button(e("u", null, "U"), "Underline", () => run("underline")),
      button("1. List", "Numbered list", () => run("insertOrderedList")),
      button("• List", "Bullet list", () => run("insertUnorderedList")),
      button("🔗 Link", "Add link", addLink),
      button("✕ Format", "Remove formatting", () => run("removeFormat"))
    ),
    e("div", {
      ref, id: "steps", contentEditable: true, suppressContentEditableWarning: true,
      role: "textbox", "aria-multiline": true, "aria-labelledby": labelId,
      onInput: emit,
      onPaste: (ev) => { // paste as plain text, not another website's styling
        ev.preventDefault();
        document.execCommand("insertText", false, ev.clipboardData.getData("text/plain"));
      },
      className: "focus-ring rich p-2 text-sm min-h-[140px] max-h-72 overflow-y-auto"
    })
  );
}

// ---- Per-post URL and SEO tags ----
function postIdFromUrl() {
  return new URLSearchParams(window.location.search).get("post");
}

const SITE_URL = "https://sevatechbihar.in/";
const HOME_DESCRIPTION = (document.querySelector('meta[name="description"]') || {}).content || "";

function setSeo(title, description, url) {
  document.title = title;
  const set = (selector, attr, value) => {
    const el = document.querySelector(selector);
    if (el) el.setAttribute(attr, value);
  };
  set('meta[name="description"]', "content", description);
  set('meta[property="og:title"]', "content", title);
  set('meta[property="og:description"]', "content", description);
  set('meta[property="og:url"]', "content", url);
  set('meta[name="twitter:title"]', "content", title);
  set('meta[name="twitter:description"]', "content", description);
  set('link[rel="canonical"]', "href", url);
}

// ---- Languages ----
// The site is written in Hindi. Other languages open through Google Translate's
// website translation (the old embeddable widget has been retired).
const LANGUAGES = [
  ["en", "English"], ["ur", "اردو (Urdu)"], ["bn", "বাংলা (Bengali)"], ["mai", "मैथिली (Maithili)"],
  ["bho", "भोजपुरी (Bhojpuri)"], ["ne", "नेपाली (Nepali)"], ["sat", "ᱥᱟᱱᱛᱟᱲᱤ (Santali)"], ["pa", "ਪੰਜਾਬੀ (Punjabi)"],
  ["gu", "ગુજરાતી (Gujarati)"], ["mr", "मराठी (Marathi)"], ["or", "ଓଡ଼ିଆ (Odia)"], ["as", "অসমীয়া (Assamese)"],
  ["ta", "தமிழ் (Tamil)"], ["te", "తెలుగు (Telugu)"], ["kn", "ಕನ್ನಡ (Kannada)"], ["ml", "മലയാളം (Malayalam)"],
  ["sa", "संस्कृत (Sanskrit)"], ["gom", "कोंकणी (Konkani)"], ["doi", "डोगरी (Dogri)"], ["mni-Mtei", "ꯃꯩꯇꯩꯂꯣꯟ (Manipuri)"],
  ["sd", "سنڌي (Sindhi)"], ["ar", "العربية (Arabic)"], ["fr", "Français"], ["es", "Español"],
  ["de", "Deutsch"], ["ru", "Русский"], ["zh-CN", "中文"], ["ja", "日本語"], ["ko", "한국어"]
];

function translatedUrl(lang, postId) {
  const page = SITE_URL + (postId ? `?post=${encodeURIComponent(postId)}` : "");
  if (lang === "hi") return page;
  return `https://translate.google.com/translate?sl=auto&tl=${lang}&u=${encodeURIComponent(page)}`;
}

function LanguageMenu({ postId }) {
  const onTranslatedPage = window.location.hostname.endsWith(".translate.goog");
  const current = onTranslatedPage ? new URLSearchParams(window.location.search).get("_x_tr_tl") || "" : "";
  return e("div", { className: "notranslate flex justify-end items-center gap-2", translate: "no" },
    e("label", { htmlFor: "language", className: "text-xs font-semibold text-gray-600" }, "🌐 भाषा / Language:"),
    e("select", {
      id: "language", value: current,
      onChange: (ev) => { if (ev.target.value) window.location.assign(translatedUrl(ev.target.value, postId)); },
      className: "focus-ring border rounded px-2 py-1 text-xs bg-white"
    },
      e("option", { value: "" }, onTranslatedPage ? "भाषा चुनें" : "हिंदी"),
      onTranslatedPage && e("option", { value: "hi" }, "हिंदी (मूल)"),
      LANGUAGES.map(([code, name]) => e("option", { key: code, value: code }, name))
    )
  );
}

function App() {
  const [posts, setPosts] = useState([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [qualFilter, setQualFilter] = useState("All");
  const [hideExpired, setHideExpired] = useState(false);
  const [openPostId, setOpenPostId] = useState(postIdFromUrl); // post shown on its own page
  const [view, setView] = useState(() => postIdFromUrl() ? "post" : "home"); // post | home | admin | about | disclaimer | privacy | terms | copyright | faq
  const [menuOpen, setMenuOpen] = useState(false);
  const [expandedId, setExpandedId] = useState(null); // which post's "documents/how to apply" is open

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newCat, setNewCat] = useState("Sarkari Job");
  const [newQual, setNewQual] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newApply, setNewApply] = useState("");
  const [newNotif, setNewNotif] = useState("");
  const [newOfficial, setNewOfficial] = useState("");
  const [newDocs, setNewDocs] = useState("");
  const [newSteps, setNewSteps] = useState(() => linesToHtml(linesToArray(DEFAULT_HOW_TO_APPLY)));
  const [newThumb, setNewThumb] = useState("");
  const [thumbBusy, setThumbBusy] = useState(false);
  const [newMetaTitle, setNewMetaTitle] = useState("");
  const [newMetaDesc, setNewMetaDesc] = useState("");
  const [newSchedule, setNewSchedule] = useState(""); // datetime-local text, "" = publish now
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [categoryName, setCategoryName] = useState("");
  const [, setTick] = useState(0); // forces a re-render for scheduled posts
  const [newFeatured, setNewFeatured] = useState(false);
  const [newDraft, setNewDraft] = useState(false);
  const [newPinned, setNewPinned] = useState(false);
  const [editingId, setEditingId] = useState(null); // post id currently being edited, or null when adding new
  const [publishing, setPublishing] = useState(false);

  // Live sync: every visitor's browser listens to Firestore in real time,
  // so a post added by the admin appears for everyone, not just this device.
  useEffect(() => {
    const unsubscribe = db.collection("posts").orderBy("createdAt", "desc")
      .onSnapshot((snapshot) => {
        const list = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        setPosts(list);
        setPostsLoading(false);
      }, () => {
        setPostsLoading(false);
      });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const unsubscribe = firebase.auth().onAuthStateChanged((user) => {
      setIsLoggedIn(!!user);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const unsubscribe = db.collection("settings").doc("categories")
      .onSnapshot((doc) => {
        const list = doc.exists ? doc.data().list : null;
        setCategories(Array.isArray(list) && list.length ? list : DEFAULT_CATEGORIES);
      }, () => {});
    return unsubscribe;
  }, []);

  // Keep the selected category valid if it gets deleted.
  useEffect(() => {
    if (!editingId && !categories.includes(newCat)) setNewCat(categories[0]);
  }, [categories, newCat, editingId]);

  // Re-check the clock so scheduled posts appear without a page reload.
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 15000);
    return () => clearInterval(timer);
  }, []);

  // Browser back / forward between post pages and the home page.
  useEffect(() => {
    const onPop = () => {
      const id = postIdFromUrl();
      setOpenPostId(id);
      setView(id ? "post" : "home");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Leaving a post page (menu, footer) must also clean the address bar.
  useEffect(() => {
    if (view !== "post" && postIdFromUrl()) window.history.pushState(null, "", window.location.pathname);
  }, [view]);

  // Posts visitors may see: not a draft, and its scheduled time has passed.
  const clock = Date.now();
  const livePosts = posts
    .filter((post) => !post.isDraft && !isScheduled(post, clock))
    .sort((a, b) => publishTime(b) - publishTime(a));
  const openPost = view === "post" ? livePosts.find((p) => p.id === openPostId) : null;

  useEffect(() => {
    if (openPost) {
      setSeo(
        openPost.metaTitle || `${openPost.title} — SevaTechBihar`,
        openPost.metaDescription || openPost.description || openPost.title,
        `${SITE_URL}?post=${openPost.id}`
      );
    } else {
      setSeo(
        filter === "All" || filter === "__featured__"
          ? "SevaTechBihar — सरकारी नौकरी, एडमिट कार्ड, रिजल्ट और योजनाएं"
          : `${filter} — SevaTechBihar`,
        HOME_DESCRIPTION,
        SITE_URL
      );
    }
  }, [filter, openPost && openPost.id, openPost && openPost.title, openPost && openPost.description,
      openPost && openPost.metaTitle, openPost && openPost.metaDescription]);

  const qualOptions = Array.from(new Set(livePosts.map((p) => p.qualification).filter(Boolean)));

  const sortedPosts = [...livePosts]
    .sort((a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0));

  const filteredPosts = sortedPosts.filter((post) => {
    const matchesSearch = post.title.toLowerCase().includes(search.toLowerCase());
    const matchesQual = qualFilter === "All" || post.qualification === qualFilter;
    const matchesExpiry = !hideExpired || !isExpired(post);
    if (!matchesSearch || !matchesQual || !matchesExpiry) return false;
    if (filter === "__featured__") return !!post.isFeatured;
    if (filter === "All") return true;
    return post.category === filter;
  });

  const handleLogin = (ev) => {
    ev.preventDefault();
    setLoginError("");
    setLoginLoading(true);
    firebase.auth().signInWithEmailAndPassword(email, password)
      .then(() => setPassword(""))
      .catch(() => setLoginError("गलत ईमेल या पासवर्ड!"))
      .finally(() => setLoginLoading(false));
  };

  const handleLogout = () => firebase.auth().signOut();

  const resetForm = () => {
    setNewTitle(""); setNewDesc(""); setNewQual(""); setNewDate("");
    setNewApply(""); setNewNotif(""); setNewOfficial("");
    setNewDocs(""); setNewSteps(linesToHtml(linesToArray(DEFAULT_HOW_TO_APPLY)));
    setNewThumb(""); setNewMetaTitle(""); setNewMetaDesc(""); setNewSchedule("");
    setNewFeatured(false); setNewDraft(false); setNewPinned(false);
    setEditingId(null);
  };

  const handleAddPost = (ev) => {
    ev.preventDefault();
    if (!newTitle.trim()) {
      alert("कृपया शीर्षक (Title) लिखें!");
      return;
    }
    const defaultDate = ALWAYS_AVAILABLE_CATEGORIES.includes(newCat) ? "Available 24/7" : "As per rules";
    if (thumbBusy) {
      alert("थंबनेल तैयार हो रहा है, एक पल रुकें।");
      return;
    }
    const stepsHtml = sanitizeHtml(newSteps);
    const stepLines = htmlToLines(stepsHtml);
    const scheduledMs = newSchedule ? new Date(newSchedule).getTime() : 0;
    const oldPost = editingId ? posts.find((p) => p.id === editingId) : null;
    let publishAt = scheduledMs ? firebase.firestore.Timestamp.fromMillis(scheduledMs) : null;
    // Time left untouched while editing: keep the stored value (the input drops seconds).
    if (oldPost && oldPost.publishAt && newSchedule === toLocalInput(toMillis(oldPost.publishAt))) {
      publishAt = oldPost.publishAt;
    }
    // Schedule removed from a still-waiting post: publish it now.
    if (!publishAt && oldPost && isScheduled(oldPost, Date.now())) {
      publishAt = firebase.firestore.Timestamp.fromMillis(Date.now());
    }
    const baseData = {
      title: newTitle,
      description: newDesc.trim(),
      category: newCat,
      qualification: newQual.trim() || "All Details Available",
      lastDate: newDate.trim() || defaultDate,
      applyLink: newApply.trim() || "#",
      notifLink: newCat === "Sarkari Job" ? (newNotif.trim() || "#") : null,
      officialLink: newOfficial.trim() || "#",
      requiredDocuments: linesToArray(newDocs),
      howToApply: stepLines,
      howToApplyHtml: stepLines.length ? stepsHtml : "",
      thumbnail: newThumb,
      metaTitle: newMetaTitle.trim(),
      metaDescription: newMetaDesc.trim(),
      publishAt: publishAt,
      isFeatured: newFeatured,
      isDraft: newDraft,
      isPinned: newPinned
    };
    setPublishing(true);
    if (editingId) {
      // Editing an existing post: keep its original date/createdAt, just
      // stamp a fresh "updatedDate" so readers can see it was revised.
      db.collection("posts").doc(editingId).update({
        ...baseData,
        // If the publish time changed, the shown date follows it.
        ...(toMillis(publishAt) !== toMillis(oldPost && oldPost.publishAt)
          ? { date: formatDate(new Date(toMillis(publishAt))), updatedDate: null }
          : { updatedDate: formatDate(new Date()) })
      })
        .then(resetForm)
        .catch(() => alert("अपडेट करने में समस्या हुई, दोबारा कोशिश करें।"))
        .finally(() => setPublishing(false));
    } else {
      db.collection("posts").add({
        ...baseData,
        date: formatDate(new Date(scheduledMs || Date.now())),
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      })
        .then(resetForm)
        .catch(() => alert("पोस्ट सेव करने में समस्या हुई, दोबारा कोशिश करें।"))
        .finally(() => setPublishing(false));
    }
  };

  // Fills the form with an existing post's data so the admin can edit it
  // instead of retyping everything or deleting and recreating the post.
  const startEdit = (post) => {
    setEditingId(post.id);
    setNewTitle(post.title || "");
    setNewDesc(post.description || "");
    setNewCat(post.category || "Sarkari Job");
    setNewQual(post.qualification === "All Details Available" ? "" : (post.qualification || ""));
    setNewDate((post.lastDate === "Available 24/7" || post.lastDate === "As per rules") ? "" : (post.lastDate || ""));
    setNewApply(post.applyLink === "#" ? "" : (post.applyLink || ""));
    setNewNotif(post.notifLink && post.notifLink !== "#" ? post.notifLink : "");
    setNewOfficial(post.officialLink === "#" ? "" : (post.officialLink || ""));
    setNewDocs((post.requiredDocuments || []).join("\n"));
    setNewSteps(sanitizeHtml(post.howToApplyHtml) || linesToHtml(
      post.howToApply && post.howToApply.length > 0 ? post.howToApply : linesToArray(DEFAULT_HOW_TO_APPLY)));
    setNewThumb(post.thumbnail || "");
    setNewMetaTitle(post.metaTitle || "");
    setNewMetaDesc(post.metaDescription || "");
    setNewSchedule(post.publishAt ? toLocalInput(toMillis(post.publishAt)) : "");
    setNewFeatured(!!post.isFeatured);
    setNewDraft(!!post.isDraft);
    setNewPinned(!!post.isPinned);
  };

  const deletePost = (id) => {
    if (confirm("क्या आप इस पोस्ट को डिलीट करना चाहते हैं?")) {
      db.collection("posts").doc(id).delete();
    }
  };

  const goHome = () => { setView("home"); setMenuOpen(false); };

  const showPost = (id) => {
    window.history.pushState(null, "", `?post=${encodeURIComponent(id)}`);
    setOpenPostId(id);
    setView("post");
    setMenuOpen(false);
    window.scrollTo(0, 0);
  };

  const handleThumb = (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = ""; // allow picking the same file again
    if (!file) return;
    setThumbBusy(true);
    compressImage(file)
      .then(setNewThumb)
      .catch(() => alert("यह इमेज पढ़ी नहीं जा सकी। JPG या PNG चुनें।"))
      .finally(() => setThumbBusy(false));
  };

  const saveCategories = (list) => db.collection("settings").doc("categories").set({ list })
    .catch(() => alert("कैटेगरी सेव नहीं हुई। Firestore Rules में 'settings' की अनुमति जाँचें।"));

  const addCategory = () => {
    const name = categoryName.trim();
    if (!name) return;
    if (name === "All" || name === "__featured__" || categories.some((c) => c.toLowerCase() === name.toLowerCase())) {
      alert("यह कैटेगरी पहले से है या यह नाम नहीं रख सकते।");
      return;
    }
    saveCategories([...categories, name]).then(() => setCategoryName(""));
  };

  const deleteCategory = (name) => {
    const used = posts.filter((p) => p.category === name).length;
    if (used > 0) {
      alert(`"${name}" में ${used} पोस्ट हैं। पहले उन्हें Edit करके दूसरी कैटेगरी में डालें या डिलीट करें।`);
      return;
    }
    if (categories.length === 1) {
      alert("कम से कम एक कैटेगरी होनी चाहिए।");
      return;
    }
    if (confirm(`"${name}" कैटेगरी हटाएं?`)) {
      saveCategories(categories.filter((c) => c !== name));
      if (filter === name) setFilter("All");
    }
  };

  return e("div", { className: "min-h-screen flex flex-col justify-between" },
    // Header
    e("header", { className: "bg-blue-700 text-white shadow-md sticky top-0 z-50" },
      e("div", { className: "max-w-4xl mx-auto px-4 py-3 flex justify-between items-center" },
        e("div", { className: "flex items-center gap-2 cursor-pointer", onClick: goHome },
          e("div", { className: "w-9 h-9 bg-white rounded-full flex items-center justify-center font-bold text-blue-800 shadow text-sm border-2 border-yellow-300" }, "STB"),
          e("div", null,
            e("p", { className: "font-brand font-bold text-base sm:text-lg tracking-wide leading-tight" },
              "SevaTech", e("span", { className: "text-yellow-300" }, "Bihar")
            ),
            e("p", { className: "text-[10px] text-blue-200" }, "By Md Meraj • Online Sarkari Kaam")
          )
        ),
        e("nav", { className: "flex items-center gap-2 relative", "aria-label": "Social and menu links" },
          e("a", { href: "https://whatsapp.com/channel/0029VbDaojb2P59hAsLi4n3j", target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-green-600 hover:bg-green-700 text-white text-xs font-semibold px-2.5 py-1.5 rounded transition flex items-center gap-1 shadow-sm", title: "WhatsApp Channel" }, "💬 WhatsApp"),
          e("a", { href: "https://youtube.com/@sevatechbihar?si=P4mgAkvPwWTH81gN", target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-red-600 hover:bg-red-700 text-white text-xs font-semibold px-2.5 py-1.5 rounded transition flex items-center gap-1 shadow-sm", title: "YouTube Channel" }, "▶ YouTube"),
          e("button", {
            onClick: () => setMenuOpen((o) => !o),
            className: "focus-ring bg-blue-900 hover:bg-blue-950 text-white text-sm font-semibold w-8 h-8 rounded border border-blue-500 transition ml-1 flex items-center justify-center",
            "aria-label": "Menu", "aria-expanded": menuOpen
          }, "☰"),
          menuOpen && e("div", { className: "absolute right-0 top-11 bg-white text-gray-800 rounded-lg shadow-lg border w-56 py-2 z-50 text-sm" },
            e("button", { onClick: goHome, className: "focus-ring w-full text-left px-4 py-2 hover:bg-gray-50" }, "🏠 Home"),
            e("button", { onClick: () => { setView("about"); setMenuOpen(false); }, className: "focus-ring w-full text-left px-4 py-2 hover:bg-gray-50" }, "ℹ️ About Us"),
            e("button", { onClick: () => { setView("disclaimer"); setMenuOpen(false); }, className: "focus-ring w-full text-left px-4 py-2 hover:bg-gray-50" }, "⚠️ Disclaimer"),
            e("button", { onClick: () => { setView("privacy"); setMenuOpen(false); }, className: "focus-ring w-full text-left px-4 py-2 hover:bg-gray-50" }, "🔐 Privacy Policy"),
            e("button", { onClick: () => { setView("terms"); setMenuOpen(false); }, className: "focus-ring w-full text-left px-4 py-2 hover:bg-gray-50" }, "📜 Terms & Conditions"),
            e("button", { onClick: () => { setView("copyright"); setMenuOpen(false); }, className: "focus-ring w-full text-left px-4 py-2 hover:bg-gray-50" }, "©️ Copyright Policy"),
            e("button", { onClick: () => { setView("faq"); setMenuOpen(false); }, className: "focus-ring w-full text-left px-4 py-2 hover:bg-gray-50" }, "❓ FAQ"),
            e("a", { href: "https://t.me/+A8kJ-e1KOq4xMjQ1", target: "_blank", rel: "noopener noreferrer", className: "focus-ring block px-4 py-2 hover:bg-gray-50" }, "📱 Telegram Channel"),
            e("a", { href: "mailto:sevatechbihar@gmail.com", className: "focus-ring block px-4 py-2 hover:bg-gray-50" }, "📧 Contact Us"),
            e("hr", { className: "my-2" }),
            e("button", { onClick: () => { setView("admin"); setMenuOpen(false); }, className: "focus-ring w-full text-left px-4 py-2 text-gray-400 hover:text-gray-700 hover:bg-gray-50 text-xs" }, "Admin Login")
          )
        )
      )
    ),

    // Ticker
    e("div", { className: "bg-red-600 text-white text-xs py-2 px-4 shadow-inner overflow-hidden", role: "status", "aria-label": "Live updates" },
      e("div", { className: "flex items-center" },
        e("span", { className: "bg-red-800 font-bold px-2 py-0.5 rounded text-[10px] uppercase tracking-wider mr-2 shrink-0" }, "Live Updates"),
        e("div", { className: "overflow-hidden flex-1" },
          e("span", { className: "ticker-track font-medium" },
            "🌟 SevaTechBihar.in पर आपका स्वागत है! सभी सरकारी नौकरी, एडमिट कार्ड और रिजल्ट की सबसे तेज अपडेट पाने के लिए हमारे WhatsApp चैनल से जुड़ें। | Bihar Police & अन्य फॉर्म यहाँ उपलब्ध हैं।"
          )
        )
      )
    ),

    e("main", { className: "max-w-4xl mx-auto px-4 py-6 flex-1 w-full space-y-6" },
      view !== "admin" && e(LanguageMenu, { postId: view === "post" ? openPostId : null }),
      view === "post" ? PostPage() :
      view === "admin" ? AdminPanel() :
      view === "about" ? InfoPage("ℹ️ About Us — SevaTechBihar के बारे में", ABOUT_TEXT) :
      view === "disclaimer" ? InfoPage("⚠️ Disclaimer", DISCLAIMER_TEXT) :
      view === "privacy" ? InfoPage("🔐 Privacy Policy", PRIVACY_TEXT) :
      view === "terms" ? InfoPage("📜 Terms & Conditions", TERMS_TEXT) :
      view === "copyright" ? InfoPage("©️ Copyright Policy", COPYRIGHT_TEXT) :
      view === "faq" ? FAQPage() :
      HomeContent()
    ),

    // Footer
    e("footer", { className: "bg-white border-t py-4 text-center text-xs text-gray-500 mt-8 space-y-2" },
      e("nav", { className: "flex justify-center flex-wrap gap-3 text-sm font-semibold", "aria-label": "Footer links" },
        e("a", { href: "https://whatsapp.com/channel/0029VbDaojb2P59hAsLi4n3j", target: "_blank", rel: "noopener noreferrer", className: "focus-ring text-green-600 hover:underline" }, "WhatsApp Channel"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("a", { href: "https://youtube.com/@sevatechbihar?si=P4mgAkvPwWTH81gN", target: "_blank", rel: "noopener noreferrer", className: "focus-ring text-red-600 hover:underline" }, "YouTube Channel"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("a", { href: "https://www.facebook.com/share/19mHNBwMFY/", target: "_blank", rel: "noopener noreferrer", className: "focus-ring text-blue-600 hover:underline" }, "Facebook Page"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("a", { href: "https://t.me/+A8kJ-e1KOq4xMjQ1", target: "_blank", rel: "noopener noreferrer", className: "focus-ring text-sky-600 hover:underline" }, "Telegram Channel"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("button", { onClick: () => setView("about"), className: "focus-ring text-blue-600 hover:underline" }, "About"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("button", { onClick: () => setView("disclaimer"), className: "focus-ring text-blue-600 hover:underline" }, "Disclaimer"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("button", { onClick: () => setView("privacy"), className: "focus-ring text-blue-600 hover:underline" }, "Privacy"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("button", { onClick: () => setView("terms"), className: "focus-ring text-blue-600 hover:underline" }, "Terms & Conditions"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("button", { onClick: () => setView("copyright"), className: "focus-ring text-blue-600 hover:underline" }, "Copyright"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("button", { onClick: () => setView("faq"), className: "focus-ring text-blue-600 hover:underline" }, "FAQ")
      ),
      e("p", { className: "text-gray-600 font-medium" }, "Contact: ", e("a", { href: "mailto:sevatechbihar@gmail.com", className: "text-blue-700 hover:underline" }, "sevatechbihar@gmail.com")),
      e("p", { className: "text-gray-600 font-medium" }, "Designed & Managed by ", e("span", { className: "text-blue-700 font-bold" }, "Md Meraj")),
      e("p", { className: "text-gray-400" }, "Copyright © 2026 SevaTechBihar. All Rights Reserved.")
    )
  );

  // ---- sub-render functions (closures over state above) ----

  function HomeContent() {
    // Jobs, Admit Card and Results always come first; the rest keep their order.
    const mainTabs = ["Sarkari Job", "Admit Card", "Result"];
    const tabs = [...mainTabs.filter((c) => categories.includes(c)), ...categories.filter((c) => !mainTabs.includes(c))];
    return e(React.Fragment, null,
      e("h1", { className: "sr-only" }, "SevaTechBihar — Bihar Sarkari Naukri, Admit Card, Result aur Yojana Updates"),

      e("section", { className: "bg-gradient-to-r from-green-600 to-emerald-700 text-white p-4 rounded-lg shadow-sm flex flex-col sm:flex-row justify-between items-center gap-3", "aria-label": "WhatsApp channel promotion" },
        e("div", null,
          e("p", { className: "font-bold text-base" }, "📢 Join SevaTechBihar WhatsApp Channel"),
          e("p", { className: "text-xs text-green-100" }, "सभी लेटेस्ट सरकारी नौकरी, रिजल्ट और एडमिट कार्ड की अपडेट सबसे पहले पाने के लिए जुड़ें।")
        ),
        e("a", { href: "https://whatsapp.com/channel/0029VbDaojb2P59hAsLi4n3j", target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-white text-green-800 hover:bg-green-50 font-bold text-xs px-4 py-2 rounded shadow transition whitespace-nowrap" }, "Join WhatsApp Now")
      ),

      e("section", { className: "bg-white p-4 rounded-lg shadow-sm border space-y-3", "aria-label": "Search and filter" },
        e("label", { htmlFor: "search", className: "sr-only" }, "Search jobs, admit cards, certificates"),
        e("input", {
          id: "search", type: "text", value: search,
          onChange: (ev) => setSearch(ev.target.value),
          placeholder: "यहाँ खोजें (Search jobs, admit cards, certificates)...",
          className: "focus-ring w-full border rounded px-3 py-2 text-sm"
        }),
        e("div", { className: "flex flex-wrap gap-2 pb-1", role: "group", "aria-label": "Filter by category" },
          FilterBtn("All", "सभी देखें"),
          FilterBtn("__featured__", "⭐ Trending"),
          tabs.map((c) => FilterBtn(c, FILTER_LABELS[c] || c))
        ),
        e("div", { className: "flex flex-wrap gap-3 items-center pt-1 border-t" },
          e("div", { className: "flex items-center gap-1.5" },
            e("label", { htmlFor: "qualFilter", className: "text-xs font-semibold text-gray-600" }, "योग्यता:"),
            e("select", {
              id: "qualFilter", value: qualFilter, onChange: (ev) => setQualFilter(ev.target.value),
              className: "focus-ring border rounded px-2 py-1 text-xs bg-white"
            },
              e("option", { value: "All" }, "सभी"),
              qualOptions.map((q) => e("option", { key: q, value: q }, q))
            )
          ),
          e("label", { className: "flex items-center gap-1.5 text-xs font-semibold text-gray-600 cursor-pointer" },
            e("input", { type: "checkbox", checked: hideExpired, onChange: (ev) => setHideExpired(ev.target.checked) }),
            "सिर्फ Active पोस्ट दिखाएं (Hide Expired)"
          )
        )
      ),

      e("section", { className: "space-y-3", "aria-label": "Job and scheme listings" },
        postsLoading ? e("div", { className: "bg-white p-6 text-center text-gray-500 text-sm rounded border" }, "लोड हो रहा है...") :
        filteredPosts.length === 0 ? e("div", { className: "bg-white p-6 text-center text-gray-500 text-sm rounded border" }, "कोई पोस्ट नहीं मिली।") :
        filteredPosts.map((post) => PostCard(post))
      ),

      !postsLoading && filteredPosts.length > 0 && RelatedSection(),

      e("section", { className: "bg-white p-5 rounded-lg shadow-sm border space-y-3", "aria-label": "Important links" },
        e("h3", { className: "font-brand font-bold text-sm text-blue-900 border-b pb-2" }, "🔗 महत्वपूर्ण लिंक्स (Important Web Links)"),
        e("div", { className: "grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs" },
          ImportantLink("https://serviceonline.bihar.gov.in", "📄 Bihar RTPS (Income/Caste/Residential)"),
          ImportantLink("https://biharboardonline.com", "🎓 Bihar School Examination Board (BSEB)"),
          ImportantLink("https://csbc.bih.nic.in", "👮‍♂️ CSBC Bihar Police Recruitment"),
          ImportantLink("https://bssc.bihar.gov.in", "📋 Bihar Staff Selection Commission (BSSC)")
        )
      )
    );
  }

  function PostPage() {
    return e("div", { className: "space-y-3" },
      e("button", { onClick: goHome, className: "focus-ring text-sm font-semibold text-blue-700 hover:underline" }, "← सभी पोस्ट देखें"),
      openPost ? PostCard(openPost, true) :
        e("div", { className: "bg-white p-6 text-center text-gray-500 text-sm rounded border" },
          postsLoading ? "लोड हो रहा है..." : "यह पोस्ट उपलब्ध नहीं है।")
    );
  }

  function FilterBtn(value, label) {
    return e("button", {
      key: value,
      onClick: () => setFilter(value),
      className: `focus-ring px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap ${filter === value ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700"}`
    }, label);
  }

  function ImportantLink(href, label) {
    return e("a", { key: href, href, target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-gray-50 hover:bg-blue-50 p-3 rounded-lg border transition flex flex-col justify-between gap-2 text-center text-gray-700 hover:text-blue-800 font-medium break-words" },
      e("span", null, label),
      e("span", { "aria-hidden": "true", className: "text-blue-600" }, "➔")
    );
  }

  function PostCard(post, full) {
    const badge = getCategoryBadge(post.category);
    const expired = isExpired(post);
    const fresh = isNewPost(post);
    const shareText = encodeURIComponent(`*${post.title}*\nयोग्यता: ${post.qualification}\nअंतिम तिथि: ${post.lastDate}\n\nपूरी जानकारी और ऑनलाइन आवेदन के लिए क्लिक करें:\n${SITE_URL}?post=${post.id}`);
    const docs = post.requiredDocuments || [];
    const steps = post.howToApply || [];
    const stepsHtml = sanitizeHtml(post.howToApplyHtml) || linesToHtml(steps);
    const hasExtra = docs.length > 0 || !!stepsHtml;
    const isOpen = full || expandedId === post.id;

    return e("article", { key: post.id, className: "bg-white p-4 rounded-lg shadow-sm border hover:border-blue-300 transition space-y-3" },
      e("div", { className: "flex justify-between items-start gap-2" },
        e("div", { className: "flex flex-wrap gap-1.5 items-center" },
          e("span", { className: `inline-block px-2 py-0.5 rounded text-[10px] font-bold ${badge.bg}` }, badge.text),
          post.isPinned && e("span", { className: "inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-800" }, "📌 Pinned"),
          post.isFeatured && e("span", { className: "inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800" }, "⭐ Trending"),
          fresh && e("span", { className: "inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-yellow-100 text-yellow-800" }, "🆕 नया")
        ),
        e("span", { className: `shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border ${expired ? "bg-red-50 text-red-700 border-red-200" : "bg-green-50 text-green-700 border-green-300"}` },
          expired ? "🔴 समाप्त (Closed)" : "🟢 Active")
      ),
      e("div", { className: "flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700" },
        e("span", null, "📅 ", e("strong", null, "प्रकाशित: "), post.date),
        post.updatedDate && post.updatedDate !== post.date && e("span", null, "🔄 ", e("strong", null, "अपडेट: "), post.updatedDate)
      ),
      post.thumbnail && e("img", {
        src: post.thumbnail, alt: post.title, loading: "lazy",
        className: `w-full rounded border object-contain bg-gray-50 ${full ? "max-h-96" : "max-h-56"}`
      }),
      e(full ? "h1" : "h2", { className: "font-brand font-bold text-base sm:text-lg text-blue-900 leading-snug" },
        e("a", {
          href: `?post=${post.id}`, className: "focus-ring hover:underline",
          onClick: (ev) => {
            if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return; // open in new tab
            ev.preventDefault();
            showPost(post.id);
          }
        }, post.title)
      ),
      post.description && e("p", { className: "text-xs text-gray-600 leading-relaxed" }, post.description),
      e("div", { className: "text-xs text-gray-600 flex flex-wrap gap-x-4 gap-y-1 pt-1" },
        e("span", null, e("strong", null, " योग्यता: "), post.qualification),
        e("span", null, e("strong", null, " अंतिम तिथि: "), post.lastDate)
      ),
      e("div", { className: "pt-2 border-t flex flex-wrap justify-between items-center gap-2" },
        e("div", { className: "flex flex-wrap gap-2" },
          e("a", { href: post.applyLink, target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-green-600 hover:bg-green-700 text-white text-xs font-semibold px-3 py-1.5 rounded transition inline-flex items-center gap-1" }, "🔗 " + badge.linkLabel),
          post.category === "Sarkari Job" && post.notifLink && e("a", { href: post.notifLink, target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-3 py-1.5 rounded transition inline-flex items-center gap-1" }, "📄 Notification"),
          e("a", { href: post.officialLink, target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-gray-800 hover:bg-gray-900 text-white text-xs font-semibold px-3 py-1.5 rounded transition inline-flex items-center gap-1" }, "🌐 Official Website")
        ),
        e("a", { href: `https://api.whatsapp.com/send?text=${shareText}`, target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-2.5 py-1.5 rounded transition inline-flex items-center gap-1" }, "📤 Share")
      ),
      hasExtra && e("div", { className: "pt-2 border-t" },
        !full && e("button", {
          onClick: () => setExpandedId(isOpen ? null : post.id),
          className: "focus-ring text-xs font-semibold text-blue-700 hover:underline"
        }, isOpen ? "▲ दस्तावेज़ व आवेदन प्रक्रिया छुपाएं" : "▼ आवश्यक दस्तावेज़ व आवेदन प्रक्रिया देखें"),
        isOpen && e("div", { className: "mt-2 space-y-3 bg-gray-50 p-3 rounded border text-xs text-gray-700" },
          docs.length > 0 && e("div", null,
            e("p", { className: "font-bold text-gray-800 mb-1" }, "📋 आवश्यक दस्तावेज़ / Required Documents"),
            e("ul", { className: "list-disc list-inside space-y-0.5" },
              docs.map((doc, i) => e("li", { key: i }, doc))
            )
          ),
          stepsHtml && e("div", null,
            e("p", { className: "font-bold text-gray-800 mb-1" }, "📝 आवेदन कैसे करें / How to Apply"),
            e("div", { className: "rich", dangerouslySetInnerHTML: { __html: stepsHtml } })
          )
        )
      )
    );
  }

  function RelatedSection() {
    const others = livePosts.filter((p) => !filteredPosts.some((f) => f.id === p.id)).slice(0, 3);
    if (others.length === 0) return null;
    return e("section", { className: "bg-blue-50/60 p-4 rounded-lg border space-y-2", "aria-label": "Related updates" },
      e("h3", { className: "font-brand font-bold text-sm text-blue-900" }, "📌 ये भी देखें"),
      e("div", { className: "space-y-1" },
        others.map((p) => e("button", {
          key: p.id,
          onClick: () => { setSearch(""); setFilter(p.category); },
          className: "focus-ring block w-full text-left text-xs text-blue-800 hover:underline bg-white px-3 py-2 rounded border"
        }, p.title))
      )
    );
  }

  function AdminPanel() {
    return e("section", { className: "bg-white p-6 rounded-lg shadow-sm border max-w-md mx-auto", "aria-label": "Admin dashboard" },
      e("div", { className: "flex justify-between items-center mb-4 border-b pb-2" },
        e("h2", { className: "font-bold text-lg text-blue-900" }, "Admin Dashboard"),
        e("button", { onClick: goHome, className: "focus-ring text-sm text-gray-500 hover:text-black" }, "✕ Close")
      ),
      !isLoggedIn ? e("form", { onSubmit: handleLogin, className: "space-y-4" },
        loginError && e("p", { className: "text-red-600 text-xs bg-red-50 p-2 rounded", role: "alert" }, loginError),
        e("div", null,
          e("label", { htmlFor: "admin-email", className: "text-xs font-semibold text-gray-700" }, "Email"),
          e("input", { id: "admin-email", type: "email", value: email, onChange: (ev) => setEmail(ev.target.value), className: "focus-ring w-full border p-2 rounded text-sm mt-1", placeholder: "admin@sevatechbihar.com" })
        ),
        e("div", null,
          e("label", { htmlFor: "admin-pass", className: "text-xs font-semibold text-gray-700" }, "Password"),
          e("input", { id: "admin-pass", type: "password", value: password, onChange: (ev) => setPassword(ev.target.value), className: "focus-ring w-full border p-2 rounded text-sm mt-1", placeholder: "Password" })
        ),
        e("button", { type: "submit", disabled: loginLoading, className: "focus-ring w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white py-2 rounded text-sm font-semibold transition" }, loginLoading ? "Signing in..." : "Login")
      ) : e("div", { className: "space-y-6" },
        e("div", { className: "flex justify-between items-center bg-gray-50 p-3 rounded border" },
          e("span", { className: "text-xs font-semibold text-green-700" }, "✓ Logged in as Admin"),
          e("button", { onClick: handleLogout, className: "focus-ring text-xs text-red-600 font-semibold underline" }, "Logout")
        ),
        e("div", { className: "space-y-2 bg-gray-50 p-4 rounded border" },
          e("h3", { className: "font-bold text-sm text-blue-900" }, "🗂️ कैटेगरीज"),
          e("div", { className: "flex flex-wrap gap-1.5" },
            categories.map((c) => e("span", { key: c, className: "inline-flex items-center gap-1 bg-white border rounded-full pl-2.5 pr-1 py-0.5 text-xs font-medium" },
              c,
              e("button", { type: "button", onClick: () => deleteCategory(c), title: `${c} हटाएं`, "aria-label": `${c} हटाएं`, className: "focus-ring text-red-600 font-bold px-1" }, "✕")
            ))
          ),
          e("div", { className: "flex gap-2" },
            e("input", {
              id: "new-category", type: "text", value: categoryName, maxLength: 40,
              onChange: (ev) => setCategoryName(ev.target.value),
              onKeyDown: (ev) => { if (ev.key === "Enter") { ev.preventDefault(); addCategory(); } },
              placeholder: "नई कैटेगरी का नाम", "aria-label": "नई कैटेगरी का नाम",
              className: "focus-ring flex-1 min-w-0 border p-2 rounded text-sm bg-white"
            }),
            e("button", { type: "button", onClick: addCategory, className: "focus-ring bg-blue-600 hover:bg-blue-700 text-white px-3 rounded text-sm font-semibold" }, "+ जोड़ें")
          )
        ),
        e("form", { onSubmit: handleAddPost, className: "space-y-3 bg-blue-50/50 p-4 rounded border" },
          e("h3", { className: "font-bold text-sm text-blue-900" }, editingId ? "✏️ पोस्ट Edit करें" : "+ नया पोस्ट जोड़ें"),
          e("div", null,
            e("label", { htmlFor: "cat", className: "text-xs font-semibold text-gray-700" }, "Category"),
            e("select", { id: "cat", value: newCat, onChange: (ev) => setNewCat(ev.target.value), className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" },
              // An old post may carry a category that was removed since.
              (categories.includes(newCat) ? categories : [...categories, newCat]).map((c) =>
                e("option", { key: c, value: c }, `${c} (${c === "Sarkari Job" ? 3 : 2} लिंक्स)`))
            )
          ),
          e("div", null,
            e("label", { htmlFor: "title", className: "text-xs font-semibold text-gray-700" }, "Title (शीर्षक)"),
            e("input", { id: "title", type: "text", value: newTitle, onChange: (ev) => setNewTitle(ev.target.value), placeholder: "जैसे: Bihar Police Admit Card...", className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" })
          ),
          e("div", null,
            e("label", { htmlFor: "desc", className: "text-xs font-semibold text-gray-700" }, "Short Description (छोटा विवरण — optional)"),
            e("textarea", { id: "desc", rows: 2, value: newDesc, onChange: (ev) => setNewDesc(ev.target.value), placeholder: "1-2 लाइन में संक्षिप्त जानकारी...", className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" })
          ),
          e("div", null,
            e("label", { htmlFor: "thumb", className: "text-xs font-semibold text-gray-700" }, "🖼️ थंबनेल / Image (optional)"),
            e("input", { id: "thumb", type: "file", accept: "image/*", onChange: handleThumb, className: "focus-ring w-full border p-2 rounded text-xs mt-1 bg-white" }),
            thumbBusy && e("p", { className: "text-xs text-gray-500 mt-1" }, "इमेज तैयार हो रही है..."),
            newThumb && e("div", { className: "mt-2 flex items-end gap-2" },
              e("img", { src: newThumb, alt: "Thumbnail preview", className: "max-h-28 max-w-[70%] rounded border" }),
              e("button", { type: "button", onClick: () => setNewThumb(""), className: "focus-ring text-xs text-red-600 font-semibold underline" }, "हटाएं")
            )
          ),
          e("div", { className: "grid grid-cols-2 gap-2" },
            e("div", null,
              e("label", { htmlFor: "qual", className: "text-xs font-semibold text-gray-700" }, "Qualification"),
              e("input", { id: "qual", type: "text", value: newQual, onChange: (ev) => setNewQual(ev.target.value), placeholder: "10th/12th", className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" })
            ),
            e("div", null,
              e("label", { htmlFor: "lastdate", className: "text-xs font-semibold text-gray-700" }, "Last Date (खाली छोड़ सकते हैं)"),
              e("input", { id: "lastdate", type: "text", value: newDate, onChange: (ev) => setNewDate(ev.target.value), placeholder: "30 Sept 2026 (optional)", className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" }),
              e("input", {
                type: "date", value: toDateInput(newDate), "aria-label": "कैलेंडर से अंतिम तिथि चुनें",
                onChange: (ev) => setNewDate(ev.target.value ? formatDate(new Date(ev.target.value + "T00:00:00")) : ""),
                className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white"
              })
            )
          ),
          e("div", null,
            e("label", { htmlFor: "apply", className: "text-xs font-semibold text-gray-700" }, "1. Apply / Download Link"),
            e("input", { id: "apply", type: "text", value: newApply, onChange: (ev) => setNewApply(ev.target.value), placeholder: "https://...", className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" })
          ),
          newCat === "Sarkari Job" && e("div", null,
            e("label", { htmlFor: "notif", className: "text-xs font-semibold text-gray-700" }, "2. Official Notification Link"),
            e("input", { id: "notif", type: "text", value: newNotif, onChange: (ev) => setNewNotif(ev.target.value), placeholder: "https://...", className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" })
          ),
          e("div", null,
            e("label", { htmlFor: "official", className: "text-xs font-semibold text-gray-700" }, newCat === "Sarkari Job" ? "3. Official Website Link" : "2. Official Website Link"),
            e("input", { id: "official", type: "text", value: newOfficial, onChange: (ev) => setNewOfficial(ev.target.value), placeholder: "https://...", className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" })
          ),
          e("div", null,
            e("label", { htmlFor: "docs", className: "text-xs font-semibold text-gray-700" }, "📋 आवश्यक दस्तावेज़ / Required Documents (हर लाइन में एक — optional)"),
            e("textarea", {
              id: "docs", rows: 4, value: newDocs, onChange: (ev) => setNewDocs(ev.target.value),
              placeholder: "आधार कार्ड / Aadhaar Card\nपहचान प्रमाण / Identity Proof\nपता प्रमाण / Address Proof\nपासपोर्ट साइज फोटो\nमोबाइल नंबर",
              className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white"
            })
          ),
          e("div", null,
            e("p", { id: "steps-label", className: "text-xs font-semibold text-gray-700" }, "📝 आवेदन कैसे करें / How to Apply (पहले से भरा है, चाहें तो बदल सकते हैं)"),
            e(RichTextEditor, { value: newSteps, onChange: setNewSteps, labelId: "steps-label" })
          ),
          e("fieldset", { className: "border rounded p-2 bg-white space-y-2" },
            e("legend", { className: "text-xs font-bold text-blue-900 px-1" }, "🔍 SEO (optional)"),
            e("div", null,
              e("label", { htmlFor: "meta-title", className: "text-xs font-semibold text-gray-700" }, `Meta Title (${newMetaTitle.length}/60)`),
              e("input", { id: "meta-title", type: "text", value: newMetaTitle, onChange: (ev) => setNewMetaTitle(ev.target.value), placeholder: "खाली छोड़ें तो पोस्ट का Title लगेगा", className: "focus-ring w-full border p-2 rounded text-sm mt-1" })
            ),
            e("div", null,
              e("label", { htmlFor: "meta-desc", className: "text-xs font-semibold text-gray-700" }, `Meta Description (${newMetaDesc.length}/160)`),
              e("textarea", { id: "meta-desc", rows: 2, value: newMetaDesc, onChange: (ev) => setNewMetaDesc(ev.target.value), placeholder: "खाली छोड़ें तो Short Description लगेगा", className: "focus-ring w-full border p-2 rounded text-sm mt-1" })
            )
          ),
          e("div", null,
            e("label", { htmlFor: "schedule", className: "text-xs font-semibold text-gray-700" }, "⏰ Schedule (खाली = अभी publish)"),
            e("div", { className: "flex gap-2 items-center mt-1" },
              e("input", { id: "schedule", type: "datetime-local", value: newSchedule, onChange: (ev) => setNewSchedule(ev.target.value), className: "focus-ring flex-1 min-w-0 border p-2 rounded text-sm bg-white" }),
              newSchedule && e("button", { type: "button", onClick: () => setNewSchedule(""), className: "focus-ring text-xs text-red-600 font-semibold underline" }, "हटाएं")
            )
          ),
          e("div", { className: "grid grid-cols-3 gap-2 bg-white p-2 rounded border" },
            e("label", { className: "flex items-center gap-1.5 text-xs font-semibold text-gray-700 cursor-pointer" },
              e("input", { type: "checkbox", checked: newFeatured, onChange: (ev) => setNewFeatured(ev.target.checked) }),
              "⭐ Trending"
            ),
            e("label", { className: "flex items-center gap-1.5 text-xs font-semibold text-gray-700 cursor-pointer" },
              e("input", { type: "checkbox", checked: newPinned, onChange: (ev) => setNewPinned(ev.target.checked) }),
              "📌 Pin"
            ),
            e("label", { className: "flex items-center gap-1.5 text-xs font-semibold text-gray-700 cursor-pointer" },
              e("input", { type: "checkbox", checked: newDraft, onChange: (ev) => setNewDraft(ev.target.checked) }),
              "🗑️ Draft"
            )
          ),
          e("div", { className: "flex gap-2" },
            e("button", { type: "submit", disabled: publishing, className: "focus-ring flex-1 bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white py-2 rounded text-sm font-semibold" },
              publishing ? (editingId ? "Updating..." : "Publishing...") : (editingId ? "Update Post" : (newSchedule && new Date(newSchedule).getTime() > Date.now() ? "⏰ Schedule Post" : "Publish Post"))
            ),
            editingId && e("button", { type: "button", onClick: resetForm, className: "focus-ring bg-gray-300 hover:bg-gray-400 text-gray-800 px-4 py-2 rounded text-sm font-semibold" }, "Cancel")
          )
        ),
        e("div", { className: "space-y-2 max-h-48 overflow-y-auto" },
          e("h4", { className: "text-xs font-bold text-gray-600" }, `Existing Posts (${posts.length})`),
          posts.map((p) => e("div", { key: p.id, className: "flex justify-between items-center bg-white p-2 rounded border text-xs" },
            e("span", { className: "truncate flex-1 pr-2 font-medium" },
              p.isPinned ? "📌 " : "", p.isFeatured ? "⭐ " : "", p.isDraft ? "🗑️(Draft) " : "",
              isScheduled(p, clock) ? `⏰(${p.publishAt.toDate().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}) ` : "",
              p.title
            ),
            e("div", { className: "flex gap-1 shrink-0" },
              e("button", { onClick: () => startEdit(p), className: "focus-ring text-blue-600 bg-blue-50 border px-2 py-1 rounded font-semibold" }, "Edit"),
              e("button", { onClick: () => deletePost(p.id), className: "focus-ring text-red-600 bg-red-50 border px-2 py-1 rounded font-semibold" }, "Delete")
            )
          ))
        )
      )
    );
  }
}

function InfoPage(title, paragraphs) {
  return React.createElement("section", { className: "bg-white p-6 rounded-lg shadow-sm border space-y-3 max-w-2xl mx-auto text-sm text-gray-700 leading-relaxed" },
    React.createElement("h2", { className: "font-brand font-bold text-lg text-blue-900 border-b pb-2 mb-2" }, title),
    paragraphs.map((p, i) => React.createElement("p", { key: i }, p))
  );
}

const ABOUT_TEXT = [
  "SevaTechBihar एक जानकारी पोर्टल है जो बिहार से जुड़ी सरकारी नौकरी, एडमिट कार्ड, रिजल्ट, प्रमाण पत्र (Caste, Residence, Income) और सरकारी योजनाओं की जानकारी सरल भाषा में एक ही जगह उपलब्ध कराता है।",
  "यह वेबसाइट Md Meraj द्वारा बनाई और संचालित की जाती है, ताकि बिहार के छात्र और नागरिक सरकारी अपडेट्स को आसानी से और तेज़ी से पा सकें।",
  "यहाँ दी गई सभी जानकारी संबंधित सरकारी विभागों की आधिकारिक वेबसाइट/नोटिफिकेशन पर आधारित होती है। किसी भी आवेदन से पहले official website पर जानकारी अवश्य verify करें।",
  "संपर्क: sevatechbihar@gmail.com"
];

const DISCLAIMER_TEXT = [
  "SevaTechBihar कोई सरकारी वेबसाइट नहीं है और न ही यह किसी सरकारी विभाग से आधिकारिक रूप से जुड़ा है।",
  "हम केवल सार्वजनिक रूप से उपलब्ध सरकारी सूचनाओं (नौकरी, रिजल्ट, एडमिट कार्ड, प्रमाण पत्र सेवाएं) को सरल भाषा में संकलित करके प्रस्तुत करते हैं।",
  "किसी भी फॉर्म को भरने, आवेदन करने या पैसे का लेन-देन करने से पहले कृपया संबंधित विभाग की आधिकारिक वेबसाइट पर जाकर जानकारी की पुष्टि अवश्य करें।",
  "जानकारी में हुई किसी भी त्रुटि, देरी या बदलाव के लिए SevaTechBihar जिम्मेदार नहीं होगा।"
];

const PRIVACY_TEXT = [
  "यह वेबसाइट आपकी कोई व्यक्तिगत जानकारी (नाम, फोन नंबर, ईमेल आदि) एकत्र नहीं करती, जब तक आप स्वयं हमें Contact/Email के माध्यम से न भेजें।",
  "वेबसाइट पर उपलब्ध सभी 'Apply Online' और 'Official Website' लिंक बाहरी सरकारी वेबसाइटों की ओर ले जाते हैं — उन वेबसाइटों की अपनी अलग Privacy Policy होती है, कृपया वहाँ जाकर उसे भी पढ़ें।",
  "भविष्य में यदि वेबसाइट पर Google Analytics या विज्ञापन (Ads) जोड़े जाते हैं, तो यह जानकारी उपयोगकर्ताओं को यहीं अपडेट कर दी जाएगी।"
];

const TERMS_TEXT = [
  "SevaTechBihar.in का उपयोग करके आप इन नियमों और शर्तों से सहमत होते हैं। कृपया वेबसाइट का उपयोग करने से पहले इन्हें ध्यान से पढ़ें।",
  "यह वेबसाइट केवल सूचना के उद्देश्य से है। यहाँ दी गई जानकारी (नौकरी, रिजल्ट, एडमिट कार्ड, योजनाएं) सार्वजनिक सरकारी स्रोतों से संकलित की जाती है और केवल सामान्य मार्गदर्शन के लिए है।",
  "किसी भी सरकारी फॉर्म को भरने, आवेदन जमा करने या शुल्क का भुगतान करने से पहले संबंधित विभाग की आधिकारिक वेबसाइट पर जाकर जानकारी की पुष्टि करना उपयोगकर्ता की जिम्मेदारी है।",
  "वेबसाइट पर मौजूद किसी भी बाहरी लिंक (Apply Online, Official Website आदि) पर क्लिक करने के बाद उपयोगकर्ता उस बाहरी वेबसाइट के अपने नियमों के अधीन होगा। SevaTechBihar उन वेबसाइटों की सामग्री के लिए जिम्मेदार नहीं है।",
  "SevaTechBihar समय-समय पर वेबसाइट की सामग्री, फीचर्स और इन नियमों को बिना पूर्व सूचना के बदलने का अधिकार सुरक्षित रखता है।",
  "किसी भी विवाद की स्थिति में यह बिहार, भारत के कानून के अंतर्गत माना जाएगा।",
  "प्रश्नों के लिए संपर्क करें: sevatechbihar@gmail.com"
];

const COPYRIGHT_TEXT = [
  "इस वेबसाइट (SevaTechBihar.in) पर मौजूद डिज़ाइन, लेआउट, लोगो और मौलिक लेखन (original content) का कॉपीराइट Md Meraj के पास सुरक्षित है, जब तक कि अलग से न बताया गया हो।",
  "बिना लिखित अनुमति के इस वेबसाइट की सामग्री को किसी अन्य वेबसाइट, ब्लॉग, समाचार-पत्र या किसी भी माध्यम पर पूरी तरह कॉपी करके प्रकाशित करना प्रतिबंधित है।",
  "व्यक्तिगत उपयोग के लिए जानकारी शेयर करना (जैसे WhatsApp पर लिंक भेजना) पूर्णतः स्वीकार्य है — बस कृपया मूल स्रोत के रूप में SevaTechBihar.in का उल्लेख करें।",
  "वेबसाइट पर दी गई सरकारी सूचनाएं, नोटिफिकेशन और आधिकारिक दस्तावेज़ संबंधित सरकारी विभागों की संपत्ति हैं — इन पर कोई कॉपीराइट दावा नहीं किया जाता।",
  "यदि आपको लगता है कि आपकी कॉपीराइट सामग्री का अनुचित उपयोग हुआ है, तो कृपया sevatechbihar@gmail.com पर संपर्क करें।"
];

const FAQ_ITEMS = [
  { q: "क्या SevaTechBihar एक सरकारी वेबसाइट है?", a: "नहीं। SevaTechBihar एक निजी जानकारी पोर्टल है। यह किसी भी सरकारी विभाग से आधिकारिक रूप से जुड़ा नहीं है — हम केवल सार्वजनिक सरकारी सूचनाओं को सरल भाषा में एक जगह उपलब्ध कराते हैं।" },
  { q: "क्या यहाँ से आवेदन करना सुरक्षित है?", a: "हम आपको सीधे संबंधित सरकारी विभाग की आधिकारिक वेबसाइट पर ले जाते हैं। आवेदन उसी आधिकारिक वेबसाइट पर होता है, हमारी वेबसाइट पर नहीं। किसी भी भुगतान से पहले वेबसाइट का URL जरूर जांच लें।" },
  { q: "क्या इस वेबसाइट पर रजिस्ट्रेशन/लॉगिन जरूरी है?", a: "नहीं, नौकरी, रिजल्ट या अन्य जानकारी देखने के लिए किसी रजिस्ट्रेशन की जरूरत नहीं है। यह पूरी तरह मुफ्त और खुली जानकारी है।" },
  { q: "मुझे नई पोस्ट/अपडेट कैसे पता चलेगा?", a: "सबसे तेज अपडेट के लिए हमारे WhatsApp Channel या YouTube Channel से जुड़ें — दोनों के लिंक वेबसाइट के हेडर और फुटर में मौजूद हैं।" },
  { q: "अगर किसी पोस्ट की जानकारी गलत या पुरानी लगे तो क्या करें?", a: "कृपया sevatechbihar@gmail.com पर मेल करके बताएं। हम जल्द से जल्द जांच करके उसे ठीक करेंगे।" },
  { q: "क्या SevaTechBihar किसी नौकरी की गारंटी देता है?", a: "नहीं। हम केवल जानकारी उपलब्ध कराते हैं। चयन प्रक्रिया, पात्रता और अंतिम निर्णय पूरी तरह संबंधित सरकारी विभाग पर निर्भर करता है।" }
];

function FAQPage() {
  return React.createElement("section", { className: "bg-white p-6 rounded-lg shadow-sm border space-y-5 max-w-2xl mx-auto text-sm text-gray-700 leading-relaxed" },
    React.createElement("h2", { className: "font-brand font-bold text-lg text-blue-900 border-b pb-2 mb-2" }, "❓ अक्सर पूछे जाने वाले सवाल (FAQ)"),
    FAQ_ITEMS.map((item, i) => React.createElement("div", { key: i, className: "space-y-1" },
      React.createElement("p", { className: "font-semibold text-blue-900" }, `Q. ${item.q}`),
      React.createElement("p", null, `A. ${item.a}`)
    ))
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(e(App));
