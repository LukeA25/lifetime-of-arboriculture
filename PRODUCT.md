# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: static HTML/CSS plus a local Python server for Stripe embedded test Checkout. The secret key stays in `.env` and is never sent to the browser. The publishable key is served to the page for Stripe.js.

## Users

People who know David M. Anderson through arboriculture, nursery, and landscape work, plus family and friends buying a copy of his collected writings. They arrive to see the book, understand what is in it, and order a copy.

## Product Purpose

Sell *A Lifetime of Arboriculture: Collection of Published Works* by David M. Anderson. Success is a clear landing page that presents the book, the award, and the contents, with a Stripe test checkout for the book. Shipping is included in the price.

## Positioning

A collected volume of David M. Anderson’s previously published arboriculture articles, issued after he received the 2026 MNLA President’s Award.

## Operating Context

Cover landing page is the chosen design. Checkout is a separate page. `checkout.html` takes 0 to 20 paperbacks at $50 each, an optional contribution from $1 to $10,000, or both. "Make a Contribution" links to `checkout.html?books=0`, which starts at 0 books with $25 selected. The family does not want a separate contribution page. Buyers may add an optional note for David of up to 500 characters, then pay in an embedded Stripe form in test mode. Orders with a book collect a US shipping address. The $50 price is flat, and shipping is not charged. The local dashboard supports test fulfillment.

## Capabilities and Constraints

- The pre-sales build includes the landing page and About page. About page is `about.html`. Checkout is `checkout.html` with Stripe embedded in the page, using test keys from `.env`.
- Shipping address is collected at checkout. Shipping is included in the $50 price and is not charged separately.
- Books and contributions are separate Stripe line items. Books use the Books tax code and contributions use Nontaxable. `server.py` turns on Stripe Tax by itself once the Stripe account has a business address and a tax registration.
- The contents section uses no photos. Its titles and page numbers come from the final PDF, `Dad's Magazine - Updated.pdf`. The older `assets/contents-1.png` and `assets/contents-2.png` have different Sales page numbers.
- The order page shows the book with a "Look Inside" preview of pages 1 to 10 (`css/reader.css`, `js/reader.js`, images in `assets/preview/`). Never publish the full PDF. `server.py` blocks PDF, Python and Markdown files, and any other host must do the same or leave them out.
- `assets/autumn-wide.webp` and the leaves in `assets/leaves/` are AI-generated. Replace them with David’s own photos when available.
- Home and About share one continuous background (`.walk`) with photos that fade into it (`.melt`). The first screen ends in a torn paper edge (`assets/torn-edge.svg`) with the next section showing below it. Avoid solid color bands between sections. The top bar has only About David and Order the Book, and the order page leaves out the Order button. The award is on the About page. The red tree photo is off the homepage because it was overused. The left-hand branch (`js/branch.js`) steps from section to section, with one clickable leaf per section.
- The section listing where the articles first appeared was removed from the homepage at the family’s request.
- The about-page paragraphs are the family’s own writing. Do not reword them. The award sentence in the career paragraph was added at the family’s request. Other site copy can be edited.
- Start the site with `.venv/bin/python server.py`. Do not use a plain static server, because that can expose `.env`.
- Do not invent testimonials, sales figures, or a medical or fundraising story. The family supplied about-page wording that includes David’s March 2026 pancreatic cancer diagnosis and that proceeds and voluntary contributions support his treatment. Use that wording on the about page.
- The book is a paperback. The final PDF has 82 pages including the cover. The ship date is not yet confirmed.
- Contact email: danderson@mayertree.com. The homepage shows it as a plain link on a paper letter beside Order a Copy. The family does not want a contact form.
- LinkedIn: https://www.linkedin.com/in/david-anderson-8a648436/

## Brand Commitments

- Title: A Lifetime of Arboriculture
- Subtitle: Collection of Published Works
- Author: David M. Anderson
- Award line supplied by the family: 2026 MNLA President’s Award Recipient
- Publication note supplied by the family: A version of these articles previously appeared in TCI Magazine (Tree Care Industry Association), the member newsletters of MAA (Massachusetts Arborist Association), MNLA (Massachusetts Nursery and Landscape Organization), Arbor Age & Tree Care Industry.

## Evidence on Hand

- Book cover: `assets/cover-redtree.png` (red tree cover). `assets/cover.png` is the same file. Previous canopy cover kept as `assets/cover-previous.png`.
- Author portrait: `assets/portrait.jpg`, cropped from `assets/portrait-color.jpg`. The earlier sepia photo is `assets/portrait-raw.jpg`.
- Conference photo: `assets/talk.png`, David with his family at TCI Expo ’26 in Tampa, where he presented Selling As A Consultant
- About-page wording supplied by the family in `Dad's Website Intro.docx`
- Framed 2026 MNLA President’s Award: `assets/award.jpg`
- Contents pages: `assets/contents-1.png`, `assets/contents-2.png`
- Public professional facts used only where confirmed: Massachusetts certified arborist; CTSP; manager at Mayer Tree Service in Essex, Massachusetts; TCI Magazine Editorial Advisory Committee.

## Product Principles

- Use the family’s real assets and wording.
- Keep the page about the book and the work.
- Keep checkout on its own page, with the Stripe form embedded there.
- Prefer confirmed facts over a long invented biography.

## Accessibility & Inclusion

Readable type, keyboard-reachable order actions, and sufficient contrast on every draft.
