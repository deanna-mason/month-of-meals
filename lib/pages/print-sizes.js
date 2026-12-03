// Printed page sizes in one place: shop-pages.js and card-pages.js plan from them, public/print.css draws them, and
// a test checks print.css agrees. Change both together. (CSS px: 96 to the inch; Letter is 816 x 1056.)

const TEXT_PX = 12.5;                 // body text and every secondary line on paper (nothing smaller)

const PAGE_PADDING = '.45in .5in';    // 7.5in x 10.1in (720 x 970 px) inside

const SHOP_COLUMN_GAP = '.35in';      // each column (720 - 34) / 2 = 343 px wide
const SHOP_ROW_LINE_PX = 18;          // a row's line (12.5px text); a row is 3px padding above and below
const SHOP_NOTE_LINE_PX = 17;         // a row's note line
const SHOP_ROW_PAD_PX = 6;
const SHOP_H3_PX = 13.5;              // the section heading's text and its 20px line (the 38px SHOP_HEAD_PX below)
const SHOP_H3_LINE_PX = 20;
const SHOP_HEAD_PX = 38;              // a section heading: its 20px line, rule and gap
const SHOP_SUB_PAD_PX = 6;
// a column's height: 970 inside, less the title row (60px + 14px under it) = 896; 880 leaves some spare
const SHOP_COLUMN_PX = 880;
const SHOP_NAME_CHARS = 30;
const SHOP_NOTE_CHARS = 44;
const SHOP_SUB_CHARS = 48;

const WH_MIN_HEIGHT = '.62in';        // a title row beside a picture
const RTITLE_PX = 34;                 // a card's hand-lettered title, on a 1.05 line
const RTITLE_LINE = 1.05;
const RW_LINE = 'normal';             // the "Enough for" line sets no line-height of its own
const CUT_MARGIN = '.1in -.2in';      // above and below the dashed cut line

const CARDS_PAGE_PADDING = '.3in .5in';
const HALF_CARD_IN = 5.08;            // a half card's least height: two cards and the .2in cut line fill 10.4in
const CARD_PADDING_IN = 0.2;
const CARD_LINE_HEIGHT = 1.42;        // 12.5px x 1.42 = 17.75px a line
const ING_COLUMN = '32%';             // ingredients 32% of 720px (about 215px), instructions the rest less a .25in gap
// characters to a line: an ingredient (with its bold amount), a step, a line across the card, the hand-lettered
// title
const ING_CHARS = 38;
const STEP_CHARS = 76;
const WIDE_CHARS = 115;
const TITLE_CHARS = 40;
// Lines a column holds. Half card: 488px - 38px padding = 450px; less title (42), "Enough for" (22), gap (14) and
// heading (22) = 350px, ~19.7 lines of 17.75px. HALF_LINES is 17 (notes share it; calibrated in Chrome: every card
// judged to fit did). Full page ~47 lines; 40 keeps a margin.
const HALF_LINES = 17;
const FULL_LINES = 40;

module.exports = {
  TEXT_PX, PAGE_PADDING,
  SHOP_COLUMN_GAP, SHOP_ROW_LINE_PX, SHOP_NOTE_LINE_PX, SHOP_ROW_PAD_PX, SHOP_H3_PX, SHOP_H3_LINE_PX, SHOP_HEAD_PX, SHOP_SUB_PAD_PX,
  WH_MIN_HEIGHT, RTITLE_PX, RTITLE_LINE, RW_LINE, CUT_MARGIN, SHOP_COLUMN_PX,
  SHOP_NAME_CHARS, SHOP_NOTE_CHARS, SHOP_SUB_CHARS,
  CARDS_PAGE_PADDING, HALF_CARD_IN, CARD_PADDING_IN, CARD_LINE_HEIGHT, ING_COLUMN,
  ING_CHARS, STEP_CHARS, WIDE_CHARS, TITLE_CHARS, HALF_LINES, FULL_LINES
};
