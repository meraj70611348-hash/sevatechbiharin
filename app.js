const e = React.createElement;
const { useState, useEffect } = React;

const db = firebase.firestore();

const CATEGORY_META = {
  "Sarkari Job": { text: "💼 Sarkari Job", bg: "bg-blue-100 text-blue-800", linkLabel: "Apply Online" },
  "Certificate & Yojana": { text: "📄 Certificate", bg: "bg-green-100 text-green-800", linkLabel: "Apply Online" },
  "Admit Card": { text: "🎫 Admit Card", bg: "bg-purple-100 text-purple-800", linkLabel: "Download Admit Card" },
  "Result": { text: "📊 Result", bg: "bg-orange-100 text-orange-800", linkLabel: "Check Result" }
};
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
  if (post.createdAt && typeof post.createdAt.toDate === "function") {
    ref = post.createdAt.toDate();
  } else {
    ref = parseDateSafe(post.date);
  }
  if (!ref) return false;
  const hours = (Date.now() - ref.getTime()) / (1000 * 60 * 60);
  return hours >= 0 && hours <= 48;
}

function App() {
  const [posts, setPosts] = useState([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [view, setView] = useState("home"); // home | admin | about | disclaimer | privacy
  const [menuOpen, setMenuOpen] = useState(false);

  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  const [newTitle, setNewTitle] = useState("");
  const [newCat, setNewCat] = useState("Sarkari Job");
  const [newQual, setNewQual] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newApply, setNewApply] = useState("");
  const [newNotif, setNewNotif] = useState("");
  const [newOfficial, setNewOfficial] = useState("");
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
    document.title = filter === "All"
      ? "SevaTechBihar — सरकारी नौकरी, एडमिट कार्ड, रिजल्ट और योजनाएं"
      : `${filter} — SevaTechBihar`;
  }, [filter]);

  const filteredPosts = posts.filter((post) => {
    const matchesSearch = post.title.toLowerCase().includes(search.toLowerCase());
    if (filter === "All") return matchesSearch;
    return matchesSearch && post.category === filter;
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

  const handleAddPost = (ev) => {
    ev.preventDefault();
    if (!newTitle.trim()) {
      alert("कृपया शीर्षक (Title) लिखें!");
      return;
    }
    const defaultDate = newCat === "Certificate & Yojana" ? "Available 24/7" : "As per rules";
    const postItem = {
      title: newTitle,
      category: newCat,
      date: new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" }),
      qualification: newQual.trim() || "All Details Available",
      lastDate: newDate.trim() || defaultDate,
      applyLink: newApply.trim() || "#",
      notifLink: newCat === "Sarkari Job" ? (newNotif.trim() || "#") : null,
      officialLink: newOfficial.trim() || "#",
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    };
    setPublishing(true);
    db.collection("posts").add(postItem)
      .then(() => {
        setNewTitle(""); setNewQual(""); setNewDate("");
        setNewApply(""); setNewNotif(""); setNewOfficial("");
      })
      .catch(() => alert("पोस्ट सेव करने में समस्या हुई, दोबारा कोशिश करें।"))
      .finally(() => setPublishing(false));
  };

  const deletePost = (id) => {
    if (confirm("क्या आप इस पोस्ट को डिलीट करना चाहते हैं?")) {
      db.collection("posts").doc(id).delete();
    }
  };

  const goHome = () => { setView("home"); setMenuOpen(false); };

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
          e("a", { href: "https://youtube.com/@sevatechbihar?si=l4aTqWMxB0KPK6Vi", target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-red-600 hover:bg-red-700 text-white text-xs font-semibold px-2.5 py-1.5 rounded transition flex items-center gap-1 shadow-sm", title: "YouTube Channel" }, "▶ YouTube"),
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
      view === "admin" ? AdminPanel() :
      view === "about" ? InfoPage("ℹ️ About Us — SevaTechBihar के बारे में", ABOUT_TEXT) :
      view === "disclaimer" ? InfoPage("⚠️ Disclaimer", DISCLAIMER_TEXT) :
      view === "privacy" ? InfoPage("🔐 Privacy Policy", PRIVACY_TEXT) :
      HomeContent()
    ),

    // Footer
    e("footer", { className: "bg-white border-t py-4 text-center text-xs text-gray-500 mt-8 space-y-2" },
      e("nav", { className: "flex justify-center flex-wrap gap-3 text-sm font-semibold", "aria-label": "Footer links" },
        e("a", { href: "https://whatsapp.com/channel/0029VbDaojb2P59hAsLi4n3j", target: "_blank", rel: "noopener noreferrer", className: "focus-ring text-green-600 hover:underline" }, "WhatsApp Channel"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("a", { href: "https://youtube.com/@sevatechbihar?si=l4aTqWMxB0KPK6Vi", target: "_blank", rel: "noopener noreferrer", className: "focus-ring text-red-600 hover:underline" }, "YouTube Channel"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("a", { href: "https://www.facebook.com/share/19LNLzhBsv/", target: "_blank", rel: "noopener noreferrer", className: "focus-ring text-blue-600 hover:underline" }, "Facebook Page"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("button", { onClick: () => setView("about"), className: "focus-ring text-blue-600 hover:underline" }, "About"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("button", { onClick: () => setView("disclaimer"), className: "focus-ring text-blue-600 hover:underline" }, "Disclaimer"),
        e("span", { "aria-hidden": "true" }, "•"),
        e("button", { onClick: () => setView("privacy"), className: "focus-ring text-blue-600 hover:underline" }, "Privacy")
      ),
      e("p", { className: "text-gray-600 font-medium" }, "Contact: ", e("a", { href: "mailto:sevatechbihar@gmail.com", className: "text-blue-700 hover:underline" }, "sevatechbihar@gmail.com")),
      e("p", { className: "text-gray-600 font-medium" }, "Designed & Managed by ", e("span", { className: "text-blue-700 font-bold" }, "Md Meraj")),
      e("p", { className: "text-gray-400" }, "Copyright © 2026 SevaTechBihar. All Rights Reserved.")
    )
  );

  // ---- sub-render functions (closures over state above) ----

  function HomeContent() {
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
        e("div", { className: "flex gap-2 overflow-x-auto pb-1", role: "group", "aria-label": "Filter by category" },
          FilterBtn("All", "सभी देखें"),
          FilterBtn("Sarkari Job", "सरकारी नौकरियां"),
          FilterBtn("Admit Card", "एडमिट कार्ड"),
          FilterBtn("Result", "रिजल्ट"),
          FilterBtn("Certificate & Yojana", "सर्टिफिकेट & योजनाएं")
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
        e("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs" },
          ImportantLink("https://serviceonline.bihar.gov.in", "📄 Bihar RTPS (Income/Caste/Residential)"),
          ImportantLink("https://biharboardonline.com", "🎓 Bihar School Examination Board (BSEB)"),
          ImportantLink("https://csbc.bih.nic.in", "👮‍♂️ CSBC Bihar Police Recruitment"),
          ImportantLink("https://bssc.bihar.gov.in", "📋 Bihar Staff Selection Commission (BSSC)")
        )
      )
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
    return e("a", { key: href, href, target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-gray-50 hover:bg-blue-50 p-2.5 rounded border transition flex justify-between items-center text-gray-700 hover:text-blue-800 font-medium" },
      e("span", null, label),
      e("span", { "aria-hidden": "true" }, "➔")
    );
  }

  function PostCard(post) {
    const badge = getCategoryBadge(post.category);
    const expired = isExpired(post);
    const fresh = isNewPost(post);
    const shareText = encodeURIComponent(`*${post.title}*\nयोग्यता: ${post.qualification}\nअंतिम तिथि: ${post.lastDate}\n\nपूरी जानकारी और ऑनलाइन आवेदन के लिए क्लिक करें:\nhttps://sevatechbihar.in`);

    return e("article", { key: post.id, className: "bg-white p-4 rounded-lg shadow-sm border hover:border-blue-300 transition space-y-3" },
      e("div", { className: "flex justify-between items-start gap-2" },
        e("div", { className: "flex flex-wrap gap-1.5 items-center" },
          e("span", { className: `inline-block px-2 py-0.5 rounded text-[10px] font-bold ${badge.bg}` }, badge.text),
          fresh && e("span", { className: "inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-yellow-100 text-yellow-800" }, "🆕 नया"),
          expired && e("span", { className: "inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-700" }, "समाप्त")
        ),
        e("time", { className: "text-[11px] text-gray-400 shrink-0" }, post.date)
      ),
      e("h2", { className: "font-brand font-bold text-base sm:text-lg text-blue-900 leading-snug" }, post.title),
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
        e("a", { href: `https://api.whatsapp.com/send?text=${shareText}`, target: "_blank", rel: "noopener noreferrer", className: "focus-ring bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-2.5 py-1.5 rounded transition inline-flex items-center gap-1" }, "🟢 Share")
      )
    );
  }

  function RelatedSection() {
    const others = posts.filter((p) => !filteredPosts.some((f) => f.id === p.id)).slice(0, 3);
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
        e("form", { onSubmit: handleAddPost, className: "space-y-3 bg-blue-50/50 p-4 rounded border" },
          e("h3", { className: "font-bold text-sm text-blue-900" }, "+ नया पोस्ट जोड़ें"),
          e("div", null,
            e("label", { htmlFor: "cat", className: "text-xs font-semibold text-gray-700" }, "Category"),
            e("select", { id: "cat", value: newCat, onChange: (ev) => setNewCat(ev.target.value), className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" },
              e("option", { value: "Sarkari Job" }, "Sarkari Job (3 लिंक्स)"),
              e("option", { value: "Certificate & Yojana" }, "Certificate & Yojana (2 लिंक्स)"),
              e("option", { value: "Admit Card" }, "Admit Card (2 लिंक्स)"),
              e("option", { value: "Result" }, "Result (2 लिंक्स)")
            )
          ),
          e("div", null,
            e("label", { htmlFor: "title", className: "text-xs font-semibold text-gray-700" }, "Title (शीर्षक)"),
            e("input", { id: "title", type: "text", value: newTitle, onChange: (ev) => setNewTitle(ev.target.value), placeholder: "जैसे: Bihar Police Admit Card...", className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" })
          ),
          e("div", { className: "grid grid-cols-2 gap-2" },
            e("div", null,
              e("label", { htmlFor: "qual", className: "text-xs font-semibold text-gray-700" }, "Qualification"),
              e("input", { id: "qual", type: "text", value: newQual, onChange: (ev) => setNewQual(ev.target.value), placeholder: "10th/12th", className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" })
            ),
            e("div", null,
              e("label", { htmlFor: "lastdate", className: "text-xs font-semibold text-gray-700" }, "Last Date (खाली छोड़ सकते हैं)"),
              e("input", { id: "lastdate", type: "text", value: newDate, onChange: (ev) => setNewDate(ev.target.value), placeholder: "30 Sept 2026 (optional)", className: "focus-ring w-full border p-2 rounded text-sm mt-1 bg-white" })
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
          e("button", { type: "submit", disabled: publishing, className: "focus-ring w-full bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white py-2 rounded text-sm font-semibold" }, publishing ? "Publishing..." : "Publish Post")
        ),
        e("div", { className: "space-y-2 max-h-48 overflow-y-auto" },
          e("h4", { className: "text-xs font-bold text-gray-600" }, `Existing Posts (${posts.length})`),
          posts.map((p) => e("div", { key: p.id, className: "flex justify-between items-center bg-white p-2 rounded border text-xs" },
            e("span", { className: "truncate flex-1 pr-2 font-medium" }, p.title),
            e("button", { onClick: () => deletePost(p.id), className: "focus-ring text-red-600 bg-red-50 border px-2 py-1 rounded font-semibold" }, "Delete")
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

ReactDOM.createRoot(document.getElementById("root")).render(e(App));
