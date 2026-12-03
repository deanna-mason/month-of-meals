// Tidies recipe titles ("Ming Tsai'S", "Chicken And Chickpeas"): displayTitle, cleanTitle (the panel's name) and
// shortTitle (grid/fridge cell). lib/pages/print.js requires this file too, so printed and screen names agree.
(function (root) {
  const SMALL = new Set(['and', 'with', 'or', 'of', 'the', 'a', 'an', 'in', 'on', 'for', 'to']);
  function displayTitle(t) {
    const text = String(t ?? '').replace(/([A-Za-z])'([A-Z])\b/g, (m, a, b) => `${a}'${b.toLowerCase()}`);
    // the title's first word keeps its capital; only whole words between spaces are lowered ("Stir-Fry" keeps its F)
    const start = text.search(/\S/);
    // a word right after a colon starts a new phrase, so it keeps its capital ("Cook the Book: The Best Chili"); a lone
    // "A" is lowered only when a joining word comes before it ("Soup with a Twist"), so "Vitamin A Salad" keeps its A
    return text.replace(/(^|\s)([A-Za-z]+)(?=\s|$)/g, (m, sp, word, at) => {
      if (at + sp.length === start || !SMALL.has(word.toLowerCase())) return m;
      const before = text.slice(0, at).trimEnd();
      if (before.endsWith(':')) return m;
      if (word.length === 1 && !SMALL.has((before.match(/([A-Za-z]+)$/) || [])[1]?.toLowerCase())) return m;
      return sp + word.toLowerCase();
    });
  }

  // ---- the panel's name ----
  // "Healthy & Delicious: Scallion Eggs" -> "Scallion Eggs": a short lead-in before a colon is a series name
  const LEAD_IN = /^([^:]{1,60}):\s*(.*)$/;
  const closed = t => (t.match(/\(/g) || []).length === (t.match(/\)/g) || []).length;
  // "… From Roy Choi's 'L.A. Son'", "… (From The Splendid Table)", "… Adapted From …", "… By Paula Deen": where the
  // recipe came from, not what it is ("Far From" is a saying, not a source)
  const SOURCE = /\s*[-–—]?\s*\(?\b(?:(?:adapted|modified|inspired|recipe|as seen)\s+)?(?<!\bfar\s)(?:from|by)\s.*$/i;
  // But a "From" with a colon after it is part of a name ("Cooking From The Glossies: …"), unless the colon is in
  // the quoted source; "Fresh From The Garden Tuna Salad" keeps it: cutting would leave one word
  function cutSource(t) {
    const m = SOURCE.exec(t);
    if (!m) return t;
    const left = t.slice(0, m.index);
    const rest = m[0];
    if (!/\p{L}/u.test(left)) return t;
    if (/:/.test(rest) && !/\b(?:from|by)\s+['"‘“]/i.test(rest)) return t;
    if (wordsOf(left).length === 1 && DISH.test(wordsOf(t.replace(/[^\p{L}\s'-]/gu, '')).at(-1) || '')) return t;
    return left;
  }
  // a title that's all in brackets or quotes: "(Korean Rice Porridge)", "'Roast Salmon With Fennel'"
  function unwrap(t) {
    const m = /^(?:\(([^()]*)\)|\[([^[\]]*)\]|\{([^{}]*)\}|"([^"]*)"|“([^“”]*)”|'(.*)'|‘(.*)’)$/.exec(t.trim());
    return m ? m.slice(1).find(x => x !== undefined).trim() : t;
  }
  const openQuote = t => (t.match(/(^|\s)['‘"“]/g) || []).length > (t.match(/['’"”](\s|$)/g) || []).length;
  function cleanTitle(title) {
    let t = String(title ?? '')
      .replace(/(?<=[A-Za-z])[\x92’]/g, '\'')        // "Joyce\x92S", "Wells’ " -> an apostrophe
      .replace(/\s+/g, ' ')
      .trim();
    t = unwrap(t).replace(/^\|\s*|\s*\|$/g, '');
    const lead = LEAD_IN.exec(t);
    if (lead && closed(lead[1]) && !openQuote(lead[1]) && lead[1].replace(/\s*\([^)]*\)/g, '').length <= 40 && /\p{L}/u.test(lead[2])) {
      const rest = unwrap(lead[2]);
      const cut = cutSource(rest);
      // "Aromatic Cauliflower: Origins From The House Of Medici": what's after the colon is a description, so the
      // dish is before it (as when it starts "A …")
      t = /^(a|an)\s/i.test(rest) || (cut !== rest && wordsOf(cut).length <= 1) ? lead[1] : rest;
    }
    t = cutSource(t);
    t = t.replace(/[\s:;,|([{\-–—+&*]+$/, '').replace(/^[\s:;,|)\]}\-–—+&*.]+/, '');
    if ((t.match(/"/g) || []).length % 2) t = t.replace(/"/g, '');
    if ((t.match(/\(/g) || []).length !== (t.match(/\)/g) || []).length) t = t.replace(/\s*\([^)]*$/, '').replace(/[()]/g, '');
    return displayTitle(t.trim());
  }

  // ---- the short name ----
  // keep the dish noun at the end ("Spinach and Feta Breakfast Pockets"), up to four words not counting joining ones
  const MAX_WORDS = 4;
  const DISH = /^(?:salads?|soups?|stews?|bowls?|pockets?|stratas?|porridges?|tacos?|burritos?|casseroles?|pies?|curry|curries|chili|chilis|frittatas?|omelett?es?|quiches?|pastas?|noodles|sandwich(?:es)?|wraps?|skewers|kebabs?|kabobs?|pizzas?|risottos?|pilafs?|gratins?|bakes?|hash|scrambles?|skillets?|stir-fry|stir-fries|burgers?|patties|cakes?|fritters|rolls|enchiladas|quesadillas?|lasagnas?|lasagnes?|bisques?|chowders?|gumbo|tarts?|muffins|pancakes|waffles|oats|oatmeal|parfaits?|smoothies?|toasts?|dips?|salsas?|slaws?|sliders|meatballs|cups|bites|boats|packets|platters?|tagines?|dal|dahl|ragouts?|ragus?|paellas?|galettes?|empanadas|calzones?|flatbreads?|crostini|bruschetta|tostadas|nachos|fajitas|dumplings|buns|shakshuka|congee|polenta|sautes?|sautés?|roasts?|braises?|tikka|masala|tortas?|pitas?|melts?|rellenos|traybakes?|stuffing|cobbler|crumble|muesli|granola)$/i;
  // the head of "Spicy Tomato Sauce With Lentils And Baked Eggs" is what goes on the dish: the dish is after "with"
  const PART = /^(?:sauce|dressing|glaze|marinade|gravy|vinaigrette|rub|butter|crust|topping|oil|syrup)$/i;
  // words a long name can lose first ("Easy Weeknight …", "The Best …")
  const FLUFF = /^(?:the|a|an|my|our|easy|easiest|quick|simple|best|healthy|healthier|homemade|perfect|ultimate|classic|favorite|famous|delicious|super|yummy|tasty|amazing|awesome|weeknight)$/i;
  const JOIN = /^(?:and|&|or|but|in|on|the|a|an|of|with|for|to|from|by|at|over|'n')$/i;
  // how it's cooked, said first: dropped whole when a name is too long ("Slow Cooker Chicken Tinga Tacos")
  const METHOD = /^(?:slow[- ]cooker|crock[- ]?pot|sous[- ]vide|one[- ]pot|one[- ]pan|sheet[- ]pan|pressure[- ]cooker|instant[- ]pot|air[- ]fryer|\d+[- ]minute)\s+/i;
  // a word a cut from the front can follow: a joining word, an owner ("Market's"), a describing word ("Glazed",
  // "Smoky"), a word ending a list item; any other cut could split a pair ("Slow | Cooker", "Bok | Choy")
  const DESCRIBE = /^(?:spicy|creamy|cheesy|crispy|crunchy|smoky|hearty|zesty|tangy|sticky|savory|savoury|fluffy|chunky|juicy|fresh|hot|cold|warm|sweet|sour|light|rich|crusty|garlicky|lemony|herby|nutty|rustic|mini|new|old|little|big)$/i;
  const SAFE_BEFORE = w => JOIN.test(w) || FLUFF.test(w) || DESCRIBE.test(w) || /(?:,|'s|s'|ed|ing|-style)$/i.test(w);

  const wordsOf = t => String(t).split(/\s+/).filter(Boolean);
  const tidy = t => t.replace(/\s+/g, ' ').replace(/\s*&\s*/g, ' and ').trim();
  const size = t => wordsOf(Array.isArray(t) ? t.join(' ') : t).filter(w => !JOIN.test(w)).length;

  // a phrase too long for a cell: lose the fluff and how it's cooked, then cut before the last "in"/"on"/"over",
  // then whose it is, then keep the last words unless that splits a pair, else the first words
  function fit(phrase) {
    let words = wordsOf(phrase);
    const start = words[0];
    for (;;) {
      if (size(words) <= MAX_WORDS) break;
      if (FLUFF.test(words[0])) { words.shift(); continue; }
      const m = METHOD.exec(words.join(' '));
      if (m && wordsOf(m[0]).length < words.length) { words = words.slice(wordsOf(m[0]).length); continue; }
      break;
    }
    if (size(words) > MAX_WORDS) {
      const cuts = words.map((w, i) => i).filter(i => i >= 2 && /^(?:in|on|over|under|atop|into)$/i.test(words[i]) && size(words.slice(0, i)) <= MAX_WORDS);
      if (cuts.length) words = words.slice(0, cuts.at(-1));
    }
    // whose it is goes first, whole: "Bi-Rite Market's Roasted Beet Salad" -> "Roasted Beet Salad", not "Market's …"
    const owner = words.findIndex(w => /(?:'s|s')$/i.test(w));
    if (size(words) > MAX_WORDS && owner >= 0 && owner < 3 && words.length - owner > 2) words = words.slice(owner + 1);
    if (size(words) > MAX_WORDS) {
      let at = 1;
      while (size(words.slice(at)) > MAX_WORDS) at++;
      while (at > 0 && at < words.length && !SAFE_BEFORE(words[at - 1])) at++;
      // no safe place, or one that leaves a single word: the first words ("Carne Asada Dry Rub", not "Asada Dry Rub
      // Mix")
      if (at >= words.length || size(words.slice(at)) <= 1) {
        const keep = [];
        for (const w of words) { if (size([...keep, w]) > MAX_WORDS) break; keep.push(w); }
        words = keep;
      } else words = words.slice(at);
    }
    // (a title's own leading "The" or "A" stays: "A Clockwork Orange"; not one left by a cut)
    while (words.length > 1 && JOIN.test(words[0]) && !(words[0] === start && /^(?:the|a|an)$/i.test(words[0]))) words.shift();
    while (words.length > 1 && JOIN.test(words.at(-1))) words.pop();
    return words.join(' ');
  }

  // "Rice, Garbanzo and Artichoke Salad": items, the last one with the dish after it
  function fromList(items) {
    const first = items[0];
    const last = wordsOf(items.at(-1));
    // an ingredient is about as long as the shortest one listed before the last
    // (and the dish keeps one word at least: "…, and Bean Porridge")
    const k = Math.min(...items.slice(0, -1).map(i => wordsOf(i).length), last.length - 1);
    // the last item ends in a dish when its last word is one, or when it's longer than the first item
    // ("Chicken & Shrimp Chow Mein": chicken and shrimp, chow mein)
    const hasDish = DISH.test(last.at(-1)) || last.length > wordsOf(first).length;
    // the dish is split off the last item only when it starts on a dish word ("Bean | Porridge"); else the last item
    // stays whole ("Feta Breakfast Pockets", "Bok Choy Stir Fry")
    const dish = hasDish && DISH.test(last[k] || '') ? last.slice(k).join(' ') : '';
    const lastItem = dish ? last.slice(0, k).join(' ') : last.join(' ');
    const whole = `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
    // the whole list when it's short ("Bucatini, Ham and Asparagus"), else the first and last items with the dish
    const names = dish ? [whole, lastItem && `${first} and ${lastItem} ${dish}`, `${first} ${dish}`] : [whole, `${first} and ${lastItem}`];
    for (const name of names.filter(Boolean)) if (size(name) <= MAX_WORDS) return name;
    // two dishes ("White Bean Salad and Feta Lettuce Cups"), or no dish named: the first
    if (!hasDish || DISH.test(wordsOf(first).at(-1))) return fit(first);
    // else the last words, which end in the dish ("Black Bean and Quinoa Burger")
    return fit(dish ? `${first} and ${lastItem} ${dish}` : `${first} and ${lastItem}`);
  }

  // the comma and "and" parts of a name, or null when it isn't a list ("Salmon, Two Ways", "Pasta, Greek Style")
  function listOf(t) {
    const parts = t.split(/\s*,\s*/).filter(Boolean);
    const andSplit = p => p.split(/\s+(?:and|&|\+)\s+/i).filter(Boolean);
    if (parts.length > 1) {
      const isList = parts.length > 2 || /^(?:and|&|or)\s/i.test(parts.at(-1)) || andSplit(parts.at(-1)).length > 1;
      if (!isList) return null;
      return [...parts.slice(0, -1), ...andSplit(parts.at(-1).replace(/^(?:and|&|or)\s+/i, ''))];
    }
    const items = andSplit(t);
    return items.length > 1 ? items : null;
  }

  // ---- sentence-style titles ----
  // "15 Minute Chicken": a time first says nothing about the dish; a name that is only a time keeps what it had
  const NUM = '(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|forty-five|sixty)';
  const TIME_LEAD = new RegExp(`^(?:(?:quick|easy|fast)\\s+)?${NUM}(?:\\s*-\\s*|\\s+)(?:minutes?|mins?|hours?|hrs?)\\b[\\s:,-]*`, 'i');
  const dropTime = t => {
    const m = TIME_LEAD.exec(t);
    if (!m) return t;
    // "Meal" or "Recipe" after the time goes too, unless it starts "Meal Prep"
    const rest = t.slice(m[0].length).replace(/^(?:meal|recipe)\b(?!\s+prep)[\s:,-]*/i, '');
    return rest.trim() ? rest : t;
  };
  // "The Only Barbecue Sauce You Need For Pork…": the dish ends where the sentence starts
  const SENTENCE = /^(?:you|your|you'll|we|i|i'm|that|which|who|need|will)$/i;
  const FRONT_FLUFF = /^(?:the|only|best|ultimate)$/i;
  const STRAY_END = /^(?:and|&|or|but|in|on|the|a|an|of|with|for|to|from|by|at|over|how|why|what|when|is|are|can|do|does|this)[\s,;:]*$/i;
  const STRAY_START = /^(?:and|&|or|but|in|on|of|with|for|to|from|by|at|over|how|why|what|when)$/i;
  function cutSentence(t) {
    const words = wordsOf(t);
    const at = words.findIndex((w, i) => i >= 2 && SENTENCE.test(w.replace(/[^\p{L}']+$/u, '')));
    if (at < 0) return t;
    let keep = words.slice(0, at);
    // fluff at the front goes with it ("The Only", "The Best", "Only"), when two words stay
    let n = 0;
    while (n < keep.length && FRONT_FLUFF.test(keep[n])) n++;
    const stripped = keep.length - n >= 2;
    if (stripped) keep = keep.slice(n);
    // a cut that leaves a stray word or a bare fluff word is worse than the sentence's own short name ("The Only
    // Bikini" from "The Only Bikini We Care About Is The Bikini Sandwich"; "Dip" from "The Dip That Makes You Dip!")
    if (keep.every(w => FRONT_FLUFF.test(w)) || (!stripped && n > 0)) return t;
    if (STRAY_END.test(keep.at(-1)) || STRAY_START.test(keep[0])) return t;
    return keep.join(' ').replace(/[\s,;:]+$/, '');
  }

  function shortTitle(title) {
    let t = cleanTitle(title)
      .replace(/\s*[([{][^()[\]{}]*[)\]}]/g, '')    // "(Make-Ahead)"
      .replace(/\s*[([{].*$/, '')                    // an unclosed "(…"
      .replace(/(^|\s)'n'?(?=\s)/gi, '$1\'n\'')        // "Mac 'N Cheese", "Mac 'N' Cheese" -> "Mac 'n' Cheese"
      .replace(/["“”‘]/g, '')
      .replace(/(^|\s)'(?!n'\s)([^'\s][^']*)'(?=\s|$)/gi, '$1$2')   // a quoted word or two: 'Crackers', 'Alfredo'
      .replace(/(^|\s)'(?!n'\s)/gi, '$1')            // a quote at a word's start ('Alfredo'), not 'n'
      .replace(/(?<!in|s|'n)'(?=\s|$)/gi, '');       // and at its end, not Jammin' or Blokes'
    // "… for Busy Weeknights", "… - Easy"; but "Corn - Cheese Casserole" is one dish
    const [lead, after] = t.split(/\s+(?:-|–|—)\s+/);
    t = after && wordsOf(lead).length === 1 && DISH.test(wordsOf(after.split(/\s+(?:for|-|–|—|\|)\s+/i)[0]).at(-1)) ? `${lead} ${after}` : t;
    t = t.split(/\s+(?:for|-|–|—|\|)\s+/i)[0];
    t = cutSentence(dropTime(t));
    t = t.replace(/[\s?!.,;:]+$/, '').replace(/\s+recipe$/i, '').replace(/[\s,;:]+$/, '');
    // "with", "w/", "W." ("Penne Without The Vodka" has none)
    const [head, tail] = t.split(/\s+(?:with|w\.)\s+|\s*\bw\/\s*/i);
    let name;
    const whole = tail && `${head} with ${tail}`;
    if (tail && (PART.test(wordsOf(head).at(-1)) || wordsOf(head).length === 1) && size(tidy(whole)) <= MAX_WORDS) {
      // "Green Chili Sauce with Pork", "Salmon with Lemon and Dill": short enough as it is
      name = whole;
    } else if (tail && PART.test(wordsOf(head).at(-1)) && !/\s(?:in|on)\s/i.test(head)) {
      // "Spicy Tomato Sauce With Lentils And Baked Eggs" -> "Tomato Sauce with Lentils": the sauce and what's first
      // in it (not the sides alone; "Mussels in Tomato Sauce With …" names its dish before the sauce)
      const first = (listOf(tail) || [tail])[0];
      // (its last two words that aren't joining ones: "Meatballs and Gravy", not "and Gravy")
      const hw = wordsOf(head);
      let from = hw.length;
      while (from > 0 && size(hw.slice(from)) < 2) from--;
      const name2 = `${hw.slice(from).join(' ')} with ${first}`;
      name = size(tidy(name2)) <= MAX_WORDS ? name2 : fit(head);
    } else if (tail && wordsOf(head).length === 1 && !listOf(head)) {
      // "Chicken With Roasted Sweet Potato Salad" -> "Chicken with Potato Salad": one word says too little
      const first = (listOf(tail) || [tail])[0];
      name = `${head} with ${wordsOf(first).slice(-2).join(' ')}`;
    } else {
      name = shortPhrase(head);
    }
    return tidy(name.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})'.!]+$/gu, ''));
  }

  function shortPhrase(t) {
    if (size(tidy(t)) <= MAX_WORDS && !/,/.test(t)) return fit(t);
    const items = listOf(t);
    if (items) return fromList(items);
    const parts = t.split(/\s*,\s*/);
    // not a list: "Chicken Soup, Ottolenghi Style" -> "Chicken Soup"; "Salmon, Two Ways" keeps both parts
    if (parts.length > 1) return wordsOf(parts[0]).length > 1 ? fit(parts[0]) : fit(parts.join(', '));
    return fit(t);
  }

  // a week's cuisine as Review and the fridge page both show it: 'middle-eastern' -> 'Middle Eastern'
  const themeName = t => String(t ?? '').trim().split(/[-_\s]+/).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

  const api = { displayTitle, cleanTitle, shortTitle, themeName };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.displayTitle = displayTitle; root.cleanTitle = cleanTitle; root.shortTitle = shortTitle; root.themeName = themeName; }
})(this);
