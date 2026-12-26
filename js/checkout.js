const $ = (id) => document.getElementById(id);
const HELP = "Email danderson@mayertree.com and we’ll help.";
const BOOK_CENTS = 5000;
const MAX_BOOKS = 20;
const MAX_GIVE_CENTS = 1000000;

const form = $("order");
const booksInput = $("books");
const amountInput = $("amount");
const noteInput = $("note");
const status = $("status");
const MAX_NOTE = 500;

const DRAFT = "draft-order";

const money = (cents) =>
  (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents % 100 ? 2 : 0
  });

const say = (text, isError = false) => {
  status.textContent = text;
  status.classList.toggle("is-error", isError);
};

const readBooks = () => {
  const count = Math.floor(Number(booksInput.value));
  return Number.isFinite(count) ? Math.min(MAX_BOOKS, Math.max(0, count)) : 0;
};

const radios = [...form.querySelectorAll("[name=give]")];
const chosen = () => radios.find((radio) => radio.checked)?.value || "";
const choose = (value) => radios.forEach((radio) => { radio.checked = radio.value === value; });

// Returns cents, or null when the typed amount can't be used. A typed amount replaces the buttons.
const readGive = () => {
  const typed = amountInput.value.trim().replace(/[$,]/g, "");
  if (!typed) return Number(chosen()) * 100;
  if (!/^\d+(\.\d{1,2})?$/.test(typed)) return null;
  const cents = Math.round(Number(typed) * 100);
  return cents >= 100 && cents <= MAX_GIVE_CENTS ? cents : null;
};

const showTitle = () => {
  const name = readBooks() === 0 ? "Make a Contribution" : "Order the Book";
  document.title = `${name} | A Lifetime of Arboriculture`;
  $("title").textContent = document.body.classList.contains("is-paying") ? "Your Order" : name;
};

const showTotals = () => {
  const books = readBooks();
  const give = readGive() || 0;
  $("sum-total").textContent = money(books * BOOK_CENTS + give);
  $("money").classList.toggle("is-chosen", amountInput.value.trim() !== "");
  $("label-books").textContent = books === 1 ? "1 book" : `${books} books`;
  $("sum-books").textContent = money(books * BOOK_CENTS);
  $("sum-give").textContent = money(give);
  $("fewer").disabled = books === 0;
  $("more").disabled = books === MAX_BOOKS;
  $("row-tax").hidden = !(config && config.taxReady && books > 0);
  showTitle();
};

// Keep the order in this tab, so a reload doesn't lose the amount or the note.
const saveDraft = () => {
  try {
    sessionStorage.setItem(DRAFT, JSON.stringify({
      books: readBooks(),
      give: chosen(),
      amount: amountInput.value,
      note: noteInput.value
    }));
  } catch {}
};

// A reload or the Back button restores everything. A fresh visit keeps only the note,
// so an amount picked earlier never slips into a new order.
const loadDraft = () => {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT));
    if (!draft) return false;
    noteInput.value = draft.note || "";
    if (performance.getEntriesByType("navigation")[0]?.type === "navigate") return false;
    booksInput.value = draft.books;
    amountInput.value = draft.amount;
    choose(draft.amount ? "" : draft.give || "0");
    return true;
  } catch {
    return false;
  }
};

const step = (by) => {
  booksInput.value = Math.min(MAX_BOOKS, Math.max(0, readBooks() + by));
  say("");
  showTotals();
  saveDraft();
};

let config = null;
const loadConfig = async () => {
  if (config) return config;
  const response = await fetch("/api/config");
  const data = await response.json();
  if (!response.ok || !data.publishableKey) throw new Error(data.error || "Checkout could not start.");
  config = data;
  return config;
};

// Stripe's color variables need plain hex values.
const appearance = {
  theme: "night",
  inputs: "spaced",
  variables: {
    colorPrimary: "#f7f7f4",
    colorBackground: "#1a291d",
    colorText: "#f7f7f4",
    colorTextSecondary: "#e4eadc",
    colorDanger: "#ffb4ad",
    fontFamily: "Outfit, sans-serif",
    fontSizeBase: "17px",
    borderRadius: "0px",
    buttonColorBackground: "#f7f7f4",
    buttonColorText: "#142014"
  }
};

let mounted = null;

const readNote = () => noteInput.value.trim().slice(0, MAX_NOTE);

const showNoteCount = () => {
  const left = MAX_NOTE - noteInput.value.length;
  $("note-count").hidden = left > 100;
  $("note-count").textContent = left === 1 ? "1 character left" : `${left} characters left`;
};

const showPayment = (on) => {
  document.body.classList.toggle("is-paying", on);
  document.body.classList.toggle("no-books", on && readBooks() === 0);
  $("side").classList.toggle("has-form", on);
  $("side-photo").hidden = on;
  $("payment").hidden = !on;
  $("change").hidden = !on;
  showTitle();
  const note = readNote();
  $("note-shown").hidden = !(on && note);
  $("note-text").textContent = note;
};

const updateFromStripe = (session) => {
  if (!config.taxReady) return;
  if (session.tax && session.tax.status === "ready") {
    $("sum-tax").textContent = session.total.taxExclusive.amount;
    $("sum-total").textContent = session.total.total.amount;
  } else {
    $("sum-tax").textContent = "Added after your address";
  }
};

const startPayment = async (books, give, note) => {
  if (!window.Stripe) throw new Error(`The payment form didn’t load. Refresh the page and try again. ${HELP}`);
  await loadConfig();
  const response = await fetch("/api/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ books, contributionCents: give, note })
  });
  const data = await response.json();
  if (!response.ok || !data.clientSecret) throw new Error(data.error || "Checkout could not start.");

  const stripe = Stripe(config.publishableKey);
  const sdk = await stripe.initCheckoutFormSdk({
    clientSecret: data.clientSecret,
    appearance,
    fonts: [{ cssSrc: "https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600&display=swap" }]
  });
  const paymentForm = sdk.createForm();
  showTotals();
  showPayment(true);
  paymentForm.mount("#checkout");
  mounted = paymentForm;

  const loaded = await sdk.loadActions();
  if (loaded.type !== "success") throw new Error(loaded.error.message);
  sdk.on("change", updateFromStripe);
  updateFromStripe(loaded.actions.getSession());

  paymentForm.on("confirm", async (event) => {
    // The form shows its own message for a declined card or a missing field.
    $("pay-status").textContent = "";
    try {
      await loaded.actions.confirm({ formConfirmEvent: event });
    } catch (error) {
      $("pay-status").textContent = `The payment didn’t go through. ${HELP}`;
    }
  });
};

const stopPayment = () => {
  if (mounted) mounted.destroy();
  mounted = null;
  $("checkout").replaceChildren();
  $("pay-status").textContent = "";
  $("sum-tax").textContent = "Added after your address";
  showPayment(false);
  showTotals();
};

$("fewer").addEventListener("click", () => step(-1));
$("more").addEventListener("click", () => step(1));
booksInput.addEventListener("input", showTotals);
booksInput.addEventListener("change", () => {
  booksInput.value = readBooks();
  showTotals();
});
form.addEventListener("input", saveDraft);
form.addEventListener("change", saveDraft);
amountInput.addEventListener("input", () => {
  // Emptying the box goes back to "None".
  choose(amountInput.value.trim() ? "" : "0");
  say("");
  showTotals();
});
noteInput.addEventListener("input", showNoteCount);
radios.forEach((radio) =>
  radio.addEventListener("change", () => {
    amountInput.value = "";
    say("");
    showTotals();
    saveDraft();
  })
);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (mounted) return;
  const books = readBooks();
  const give = readGive();
  if (give === null) {
    say("Enter an amount from $1 to $10,000.", true);
    amountInput.focus();
    return;
  }
  if (books === 0 && give === 0) {
    say("Add a book or a contribution to continue.", true);
    return;
  }
  const button = $("continue");
  button.disabled = true;
  say("Loading the payment form…");
  try {
    await startPayment(books, give, readNote());
    say("");
    $("payment-title").focus({ preventScroll: true });
    const target = matchMedia("(max-width: 860px)").matches ? $("side") : document.body;
    target.scrollIntoView({ block: "start" });
  } catch (error) {
    stopPayment();
    say(error.message || `Checkout could not start. ${HELP}`, true);
  } finally {
    button.disabled = false;
  }
});

$("change").addEventListener("click", () => {
  stopPayment();
  say("");
  booksInput.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
});

// "Make a Contribution" links here with ?books=0, which starts at no books and $25.
if (!loadDraft()) {
  const asked = new URLSearchParams(location.search).get("books");
  if (/^\d+$/.test(asked || "")) booksInput.value = Math.min(MAX_BOOKS, Number(asked));
  if (readBooks() === 0) choose("25");
  saveDraft();
}
showNoteCount();
showTotals();
loadConfig().then(showTotals).catch(() => {});
