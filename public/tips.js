// The food tips shown while a plan builds: short, each checked against a source (docs/tips-sources.md). "food" names
// an ingredient drawing so a tip can show it and be preferred when the plan uses that food. Also required by tests.
(function (root) {
  const TIPS = [
    { id: "bell-pepper-four-sides", kind: "prep", food: "bell-pepper", text: "Cut the stem off a bell pepper, set it cut-side down, and slice down the sides around the core. The seeds stay attached to the core instead of scattering across your board." },
    { id: "pound-and-freeze-chicken-flat", kind: "prep", food: "chicken-breast", text: "Pound chicken breasts to an even thickness and freeze them flat in a freezer bag. Flat packages thaw faster than rounded ones, and in cold water (changed every 30 minutes) a 1-pound package thaws in about an hour; cook it right after." },
    { id: "wash-berries-before-eating", kind: "prep", food: "berries", text: "Wash strawberries right before you eat them, not when you get home. They soak up water like little sponges, and once wet they turn to mush and mold quickly, even if you pat them dry." },
    { id: "salmon-off-heat-at-145", kind: "prep", food: "salmon-fillet", text: "Take salmon off the heat as soon as the thickest part hits 145°F, or turns opaque and just starts to flake with a fork. It keeps cooking: in America's Test Kitchen's tests, 1-inch fillets rose an average of 7 degrees (250°F oven) to 27 degrees (450°F oven) in the 5 minutes after coming out." },
    { id: "freeze-peeled-ginger", kind: "prep", food: "ginger", text: "Peel ginger, freeze it whole, and grate it straight from frozen. Freezing slows the enzymes that turn ginger mushy, so in America's Test Kitchen's test it was still firm, flavorful, and easy to grate after four weeks." },
    { id: "freeze-other-half-onion", kind: "prep", food: "onion", text: "If you only need half an onion, chop the other half and freeze it flat in a zipper bag. Freezing makes onion soft, so save it for cooked dishes (not salads); it can go into the pan without thawing." },
    { id: "frozen-butternut-squash", kind: "prep", food: "butternut-squash", text: "Buy butternut squash frozen and already cubed. It skips the hardest prep job, peeling a tough skin and cutting dense flesh, and frozen cubes roast at 450°F in about 20 minutes." },
    { id: "smash-garlic-to-peel", kind: "prep", food: "garlic", text: "Trim the root end of a garlic clove, then press it gently with the flat side of your chef's knife. The papery skin cracks and falls right off." },
    { id: "freeze-cooked-rice-flat", kind: "prep", food: "rice", text: "Cook a big batch of rice, spread it on a baking sheet to cool, then freeze it flat in a zipper bag. It goes straight into the pan or microwave with no thawing." },
    { id: "shallow-containers-two-hours", kind: "prep", food: "chicken", text: "Split a big batch of cooked food into shallow containers so it cools quickly, and get it into the fridge within 2 hours of cooking (1 hour if it's above 90°F)." },
    { id: "reheat-leftovers-165", kind: "prep", food: "rotisserie-chicken", text: "Reheat leftovers until they reach 165°F in the middle, checked with a food thermometer. That's the FDA's number for leftovers and casseroles." },
    { id: "eggs-in-carton", kind: "prep", food: "whole-eggs", text: "Keep eggs in their original carton in the fridge and use them within 3 weeks. Hard-cooked eggs, shell on or peeled, are good for 1 week." },
    { id: "refreeze-only-fridge-thawed", kind: "prep", food: "ground-beef", text: "Thaw meat in the fridge if you might change plans: fridge-thawed meat can be refrozen raw. Meat thawed in cold water or the microwave has to be cooked before it goes back in the freezer." },
    { id: "ground-meat-160-not-color", kind: "prep", food: "ground-pork", text: "Cook ground beef or pork to 160°F (ground chicken or turkey to 165°F) and check with a thermometer, not by color. Browned in the middle doesn't tell you it's done." },
    { id: "pork-chops-145-rest", kind: "prep", food: "pork-chops", text: "Pork chops are done at 145°F, followed by a 3-minute rest." },
    { id: "no-frozen-meat-slow-cooker", kind: "prep", food: "chicken-thighs", text: "Thaw chicken before it goes into the slow cooker. Many meats can be cooked straight from frozen, but Illinois Extension says never in a slow cooker." },
    { id: "marinate-in-fridge", kind: "prep", food: "steak", text: "Marinate meat in the fridge, never on the counter, and set some marinade aside before the raw meat goes in if you want it as a sauce. Marinade that has touched raw meat must be brought to a boil before serving." },
    { id: "basil-on-counter", kind: "prep", food: "basil", text: "Keep basil out of the fridge: stand it in a glass of water on the counter like a bouquet. Cold can turn basil leaves black." },
    { id: "tender-herbs-damp-towel", kind: "prep", food: "dill", text: "Wrap the stems of dill, cilantro, or parsley in a damp paper towel and put them in a loose, unsealed plastic bag in the fridge. They keep moisture but still get air." },
    { id: "mushrooms-original-container", kind: "prep", food: "mushrooms", text: "Store packaged mushrooms in their original container, and loose ones in a zipper bag left partly open. America's Test Kitchen found that the popular paper-bag and damp-towel methods make them go bad faster." },
    { id: "freeze-broth-in-trays", kind: "prep", food: "broth", text: "Freeze leftover broth in ice cube trays or muffin tins, then move the frozen pucks to a zipper bag. You can grab just a splash for a pan sauce." },
    { id: "tomato-paste-log", kind: "prep", food: "tomato-paste", text: "Open both ends of a tomato paste can, push the paste out into a zipper bag, and freeze it. Then just cut off what you need from the frozen log." },
    { id: "freeze-hard-cheese", kind: "prep", food: "cheddar", text: "Freeze extra cheddar, mozzarella, or Parmesan wrapped tightly in foil and sealed in a zipper bag. America's Test Kitchen found these cheeses all freeze well." },
    { id: "freeze-extra-butter", kind: "prep", food: "butter", text: "Freeze extra sticks of butter in a zipper bag. Even unopened butter can pick up off-flavors after more than a month in the fridge." },
    { id: "sulfur-smell-overcooking", kind: "science", food: "broccoli", text: "Cook cabbage and broccoli just until tender. Cabbage's isothiocyanates break down into smelly sulfur compounds the longer it cooks, and overcooked broccoli develops a strong sulfur odor too." },
    { id: "green-ring-egg-yolk", kind: "science", food: "whole-eggs", text: "To avoid the gray-green ring on hard-cooked eggs, don't overcook them, and cool them in ice water right away. The ring is sulfur from the white reacting with iron from the yolk to form ferrous sulfide; it looks odd but is harmless." },
    { id: "maillard-needs-dry-surface", kind: "science", food: "steak", text: "Pat meat dry before searing. Browning (the Maillard reaction) happens above about 280°F, but water can't get hotter than 212°F, so a wet surface has to steam dry before it can brown." },
    { id: "brine-dried-beans", kind: "science", food: "black-beans", text: "Soak dried beans in salt water: 3 tablespoons of table salt in 4 quarts of water per pound, for 8 to 24 hours. Sodium replaces some of the calcium and magnesium in the skins, so they cook up tender and burst less." },
    { id: "rinse-rice-starch", kind: "science", food: "rice", text: "Rinse white rice until the water runs mostly clear. That washes off the loose surface starch left from milling (amylopectin), the sticky kind that glues grains together." },
    { id: "baking-soda-caramelized-onions", kind: "science", food: "onion", text: "Stir a little baking soda dissolved in water into onions near the end of caramelizing. It raises the pH, which speeds browning, and it also helps turn the onion's flavorless inulin into sweet fructose." },
    { id: "rinse-closed-cap-mushrooms", kind: "science", food: "mushrooms", text: "It's fine to rinse white and cremini mushrooms; just do it before slicing. In America's Test Kitchen's 1-minute soak test, mushrooms without exposed gills took on almost no water, while gilled ones like portobello and shiitake soaked up as much as 25% of their weight." },
    { id: "cilantro-soap-gene", kind: "science", food: "cilantro", text: "Serve cilantro on the side when cooking for a crowd. A 2012 study of 14,604 people linked tasting it as soapy to a gene variant near OR6A2, a smell receptor that picks up cilantro's aldehydes." },
    { id: "milk-not-water-for-chili-burn", kind: "science", food: "jalapeno", text: "If you have too much jalapeño, drink milk, not water. In Penn State tests, both dairy and soy milk beat water at cutting capsaicin's burn, and fat-free milk worked as well as whole, so protein matters, not just fat." },
    { id: "cut-garlic-before-freezing", kind: "science", food: "garlic", text: "Mince garlic before you freeze it, not after. Cutting releases the enzyme that creates garlic's pungent flavor, and freezing slows that enzyme down, so let it work first; America's Test Kitchen adds ½ teaspoon of oil per clove to protect the flavor." },
    { id: "frozen-cream-cheese-grainy", kind: "science", food: "cream-cheese", text: "Use frozen cream cheese in biscuits or pound cake, not as a spread or in cheesecake. Freezing separates water from protein: the water forms ice crystals and the proteins clump, so it thaws grainy." },
    { id: "apples-ethylene", kind: "science", food: "apple", text: "Keep apples away from carrots and leafy greens, even in the fridge. Apples give off lots of ethylene, a ripening gas that turns carrots bitter and greens yellow and limp." },
    { id: "cooking-wine-swap", kind: "swap", food: "cooking-wine", text: "If you have no cooking wine, use ½ cup broth plus 1 teaspoon wine vinegar or lemon juice for each ½ cup of wine. For white wine, the same amount of apple juice or white grape juice also works." },
    { id: "buttermilk-swap", kind: "swap", food: "buttermilk", text: "Out of buttermilk? Put 1 tablespoon of lemon juice or vinegar in a measuring cup, add regular milk to make 1 cup, and let it stand 5 minutes." },
    { id: "cornstarch-flour-swap", kind: "swap", food: "cornstarch", text: "Thickening with flour instead of cornstarch? Use 2 tablespoons of flour for every 1 tablespoon of cornstarch." },
    { id: "self-rising-flour-swap", kind: "swap", food: "flour", text: "No self-rising flour? For each cup, use 1 cup minus 2 teaspoons of all-purpose flour, plus 1½ teaspoons baking powder and ½ teaspoon salt." },
    { id: "garlic-powder-swap", kind: "swap", food: "garlic", text: "Out of fresh garlic? Use ⅛ teaspoon of garlic powder for each small clove." },
    { id: "fresh-to-dried-herbs", kind: "swap", food: "parsley", text: "Swapping dried herbs for fresh? Use 1 teaspoon dried leaf herbs (or ½ teaspoon ground) for every tablespoon of fresh." },
    { id: "tomato-paste-to-sauce", kind: "swap", food: "tomato-paste", text: "Out of tomato sauce? Stir ¾ cup of tomato paste into 1 cup of water to make 2 cups." },
    { id: "heavy-cream-for-baking", kind: "swap", food: "heavy-cream", text: "For baking, use ⅓ cup butter plus ¾ cup milk for each cup of heavy cream. It works in batters but won't whip." },
    { id: "yogurt-for-sour-cream", kind: "swap", food: "yogurt", text: "Out of sour cream? Swap in plain yogurt cup for cup." },
    { id: "cottage-cheese-for-mayo", kind: "swap", food: "cottage-cheese", text: "Making chicken or egg salad? Replace some of the mayonnaise with cottage cheese blended smooth, or with sour cream or yogurt." },
    { id: "brown-sugar-swap", kind: "swap", food: "brown-sugar", text: "No brown sugar? Mix 1 cup of granulated sugar with ¼ cup of unsulphured molasses for each cup." },
    { id: "oats-for-bread-crumbs", kind: "swap", food: "bread-crumbs", text: "Out of dry bread crumbs for meatballs or meatloaf? Use ⅔ cup rolled oats for every ¼ to ⅓ cup of crumbs, or one slice of bread." },
    { id: "fleischmann-yeast-1868", kind: "history", food: "yeast", text: "Fleischmann's dates America's first commercially produced yeast to 1868, when the Fleischmann brothers came to the US and patented a compressed yeast cake. Before the 1800s, many bakers skimmed barm, the yeasty foam on fermenting beer." },
    { id: "ketchup-fish-sauce-origin", kind: "history", food: "ketchup", text: "Ketchup's ancestor, kê-tsiap in Hokkien Chinese, was a pickled fish brine from China's Fujian province. The first ketchup recipe in print, in Eliza Smith's 1758 cookbook, was made with anchovies, not tomatoes." },
    { id: "granula-dansville-1863", kind: "history", food: "granola", text: "Granola goes back to Granula, a baked graham-flour cereal Dr. James Caleb Jackson made in Dansville, New York, as early as 1863. It was so hard it had to soak, usually in milk, before anyone could eat it." },
    { id: "hass-avocado-postman", kind: "history", food: "avocado", text: "The Hass avocado began as a chance seedling bought by a California postman, Rudolph Hass, in the late 1920s. His children liked its fruit best, and he patented the tree in 1935." },
    { id: "tabasco-cologne-bottles", kind: "history", food: "hot-sauce", text: "Edmund McIlhenny first bottled his Avery Island pepper sauce in used cologne bottles. He grew his first commercial pepper crop in 1868 and made 658 bottles of Tabasco in 1869." },
    { id: "appert-bottled-peas", kind: "history", food: "peas", text: "In 1806, the French food writer Grimod de la Reynière praised Nicolas Appert's preserved peas as 'green, tender and more flavorful than those eaten at the height of the season.' Three years later, France awarded Appert its prize for a new way to preserve food: the start of canning." },
    { id: "tomato-wolf-peach", kind: "history", food: "tomatoes", text: "Europeans first grew tomatoes mostly as ornamental plants and called them 'wolf peach' and 'poison apple.' Tomatoes came back to the Americas with European colonists in the early 1700s." },
    { id: "potato-andes-highlands", kind: "history", food: "potatoes", text: "Potatoes were first domesticated in the Andes mountains of South America. Farmers in Peru, Bolivia, and Ecuador still grow native varieties there, 3,500 to 4,200 meters up." },
    { id: "corn-teosinte-mexico", kind: "history", food: "corn", text: "Corn was domesticated as early as 9,000 years ago in what's now southwest Mexico, from a wild grass called teosinte. It reached South America within 1,500 years but took nearly 5,000 years to reach the US Southwest." },
    { id: "worcestershire-worcester-1837", kind: "history", food: "worcestershire", text: "Worcestershire sauce was first made and sold in 1837 by John Wheeley Lea and William Henry Perrins, two chemists on Broad Street in Worcester, England." },
    { id: "peanut-butter-not-carver", kind: "history", food: "peanut-butter", text: "George Washington Carver didn't invent peanut butter. In 1884, Montreal chemist Marcellus Gilmore Edson patented a peanut paste with 'a consistency like that of butter, lard or ointment,' meant to be mixed with sugar into candy." }
  ];

  const KIND_LABELS = { prep: 'Prep tip', science: 'Science', swap: 'Swap', history: 'Food history' };

  // Next tip: unseen tips about foods in this plan first, then any unseen tip; once every tip has been
  // seen, the seen set is emptied (in place) and it starts over. rand is injectable so tests are deterministic.
  function pickTip(planFoods, seen, rand = Math.random) {
    const foods = planFoods || new Set();
    let pool = TIPS.filter(t => !seen.has(t.id));
    if (!pool.length) { seen.clear(); pool = TIPS.slice(); }
    const mine = pool.filter(t => foods.has(t.food));
    const from = mine.length ? mine : pool;
    const tip = from[Math.min(from.length - 1, Math.floor(rand() * from.length))];
    seen.add(tip.id);
    return tip;
  }

  const api = { TIPS, KIND_LABELS, pickTip };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.tips = api;
})(this);
