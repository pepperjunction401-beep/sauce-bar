/**
 * cart-engine.js
 * Pepper Junction — Session Cart Engine v2.1
 *
 * Purchase Progress Badge update:
 * - Behavior unchanged
 * - Active Purchase Progress art folder is now:
 *   assets/badges/purchase-progress/
 */

(function () {
  'use strict';

  var CART_KEY = 'pj_cart';
  var CART_EVENT = 'pj-cart-updated';
  // Native Cart uses isolated Testing only on localhost, just like PJAuth.
  var localDev = window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';
  var CHECKOUT_ENDPOINT = 'https://' +
    (localDev ? 'slubpfmpjgoupujptayy' : 'cdbenwthxhypuuipyjlv') +
    '.supabase.co/functions/v1/square-checkout';
  var lifetimeContext = null;
  var checkoutInFlight = false;
  var cashRegisterAudio = null;
  var cartEngineScript = document.currentScript;

  function prepareCashRegister() {
    if (!cashRegisterAudio) {
      var audioUrl = cartEngineScript && cartEngineScript.src
        ? new URL('../audio/pj_cash_register.mp3', cartEngineScript.src).href
        : 'assets/audio/pj_cash_register.mp3';
      var audio = new Audio();
      audio.preload = 'auto';
      audio.volume = 0.35;
      audio.src = audioUrl;
      cashRegisterAudio = audio;
    }
    return cashRegisterAudio;
  }

  // Optional shopping feedback; never interrupt a cart operation.
  function playCashRegister() {
    try {
      prepareCashRegister();
      cashRegisterAudio.pause();
      cashRegisterAudio.currentTime = 0;
      var playback = cashRegisterAudio.play();
      if (playback && typeof playback.catch === 'function') {
        playback.catch(function () {});
      }
    } catch (_) {}
  }

  function money(value) {
    var n = Number(value || 0);
    return Math.round(n * 100) / 100;
  }

  function normalizeQty(qty) {
    var n = parseInt(qty, 10);
    if (isNaN(n) || n < 1) return 1;
    return n;
  }

  function slugify(value) {
    return String(value || '')
      .toLowerCase()
      .replace(/&/g, 'and')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function readCart() {
    try {
      var raw = sessionStorage.getItem(CART_KEY);
      if (!raw) return { items: [] };

      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.items)) {
        return { items: [] };
      }

      return parsed;
    } catch (e) {
      return { items: [] };
    }
  }

  function writeCart(cart) {
    try {
      sessionStorage.setItem(CART_KEY, JSON.stringify(cart));
      notify();
      return true;
    } catch (e) {
      console.warn('PJCart: sessionStorage unavailable.', e);
      return false;
    }
  }

  function notify() {
    try {
      window.dispatchEvent(new CustomEvent(CART_EVENT, {
        detail: getCartSummary()
      }));
    } catch (e) {}
  }

  function normalizeProduct(product) {
    if (!product) {
      throw new Error('PJCart.addItem requires a product object.');
    }

    var productId = product.product_id || product.productId || product.slug;

    if (!productId) {
      throw new Error('PJCart product requires product_id or slug.');
    }

    return {
      product_id: String(productId),
      slug: String(product.slug || productId),
      product_name: String(product.product_name || product.productName || product.name || 'Pepper Junction Product'),
      brand: String(product.brand || ''),
      price: money(product.price),
      square_id: String(product.square_id || product.squareId || ''),
      square_url: String(product.square_url || product.squareUrl || ''),
      image: String(product.image || ''),
      quantity: normalizeQty(product.quantity || 1),
      category: String(product.category || ''),
      heat_category: String(product.heat_category || product.heatCategory || ''),
      food_style: String(product.food_style || product.foodStyle || ''),
      best_pairings: String(product.best_pairings || product.bestPairings || product['Best Food Pairings'] || ''),
      added_at: product.added_at || new Date().toISOString()
    };
  }

  function isReviewReward(item) {
    return !!(item && item.kind === 'pj_review_reward' &&
      /^pj-review-reward-row-[1-9][0-9]*$/.test(String(item.product_id || '')));
  }

  // A reward is a genuine Pepper Junction CART line; the server remains the
  // authority for entitlement, Square price, selected SKU and redemption.
  function setReviewReward(rowNumber, product) {
    var row = Number(rowNumber);
    var slug = product && String(product.slug || '');
    if (!Number.isInteger(row) || row < 1 || !/^[a-z0-9][a-z0-9-]*$/.test(slug))
      throw new Error('A server-verified Review Board selection is required.');
    var cart = readCart();
    if (cart.loyalty_reward) throw new Error('Remove the Loyalty Bridge selection before adding a Review Board reward.');
    var existingReward = cart.items.find(isReviewReward);
    // Preserve the cart snapshot across Square's return redirect for verified
    // redemption. Re-adding an unchanged reward must not mutate the paid order.
    if (existingReward && existingReward.reward_row_number === row &&
        existingReward.reward_product_slug === slug) return getCartSummary();
    // One complimentary reward per checkout; ordinary paid SKU remains separate.
    cart.items = cart.items.filter(function(item){return !isReviewReward(item);});
    cart.items.push({
      kind: 'pj_review_reward',
      product_id: 'pj-review-reward-row-' + row,
      reward_row_number: row,
      reward_product_slug: slug,
      slug: slug,
      product_name: String(product.name || slug.replace(/-/g, ' ')) + ' (Review Board Reward)',
      brand: String(product.brand || 'Pepper Junction'),
      price: 0, quantity: 1, price_source: 'pj-review-reward',
      image: String(product.image || ''), category: 'Complimentary Reward',
      added_at: new Date().toISOString()
    });
    writeCart(cart);
    return getCartSummary();
  }

  function getReviewReward() {
    return readCart().items.find(isReviewReward) || null;
  }

  // Loyalty Bridge selection lives in the existing session cart, not in a
  // reservation, wallet debit, payment link, or second checkout.
  function getLoyaltyReward() {
    return readCart().loyalty_reward || null;
  }

  // Short cart names and pictures for the bridge rewards. Display only: the
  // server alone decides the reward, its cost and its price.
  var LOYALTY_NAMES = {
    'walker-son-slap-ya-mama-cajun-original': ['Slap Ya Mama', 'Walker & Son'],
    'walker-son-slap-ya-mama-cajun-hot': ['Slap Ya Mama', 'Walker & Son'],
    'walker-son-slap-ya-mama-hot-sauce': ['Slap Ya Mama', 'Walker & Son'],
    'ass-kickin-habanero-garlic-salt': ['Habanero Garlic', 'Ass Kickin'],
    'heartbreaking-dawns-the-green': ['The Green', "Heartbreaking Dawn's"],
    'dirty-dicks-hot-tropical-hot-sauce': ['Hot Tropical', "Dirty Dick's"],
    'sucklebusters-original-bbq': ['Original BBQ', 'Sucklebusters'],
    'sauce-crafters-colon-cleaner-mustard': ['Colon Cleaner', 'Sauce Crafters'],
    'sucklebusters-hogwaller-14oz': ['Hogwaller', 'Sucklebusters'],
    '2-pig-mafia-steak-seasoning-14oz': ['Steak Seasoning', '2 Pig Mafia'],
    'ariston-garlic-infused-olive-oil': ['Garlic Oil', 'Ariston'],
    'ariston-fig-infused-balsamic-vinegar': ['Fig Balsamic', 'Ariston']
  };
  var LOYALTY_DISCOUNT_ART = {10: 'tacoma-narrows', 15: 'sf-oakland-bay', 20: 'golden-gate'};

  function getLoyaltyDisplay() {
    var reward = getLoyaltyReward();
    if (!reward) return null;
    var slug = String(reward.reward_product_slug || '');
    if (reward.reward_kind !== 'product') {
      var art = LOYALTY_DISCOUNT_ART[reward.discount_percent];
      return {
        name: String(reward.discount_percent) + '% Off', brand: 'Loyalty Bridge',
        image: art ? 'assets/badges/loyalty/badge-loyalty-' + art + '.png' : 'assets/PJ-logo.png',
        price: String(reward.discount_percent) + '% off', credits: reward.tier_cost
      };
    }
    var known = LOYALTY_NAMES[slug];
    return {
      name: known ? known[0] : slug.replace(/-/g, ' '),
      brand: known ? known[1] : 'Loyalty Bridge',
      image: 'assets/sauces/' + slug + '.png', price: '$0.00', credits: reward.tier_cost
    };
  }

  function clearLoyaltyReward() {
    var cart = readCart();
    delete cart.loyalty_reward;
    writeCart(cart);
    return getCartSummary();
  }

  async function selectLoyaltyReward(tokenNumber) {
    var token = Number(tokenNumber);
    if (!Number.isInteger(token) || token < 1 || token > 15)
      throw new Error('Invalid Loyalty Bridge token.');
    var auth = window.PJAuth;
    if (!auth || !auth.enabled || !auth.client || !await auth.verifiedUser())
      throw new Error('Sign in to select a Loyalty Bridge reward.');
    var result = await auth.client.rpc('pj_loyalty_my_exchange_quote', {
      p_token_number: token
    });
    var q = result && !result.error && result.data;
    // The authenticated server owns eligibility, cost and reward definition.
    // A quote is not a redemption and cannot debit PJ Credits.
    if (!q || q.status !== 'qualifies' || q.token_number !== token ||
        !Number.isInteger(q.tier_cost) || q.tier_cost < 1 ||
        q.tier_cost > 275 || !Number.isInteger(q.current_credits) ||
        q.current_credits < q.tier_cost || q.current_credits > 275)
      throw new Error('This Loyalty Bridge reward is not currently available.');
    var product = q.reward_kind === 'product' &&
      typeof q.reward_product_slug === 'string' &&
      /^[a-z0-9][a-z0-9-]*$/.test(q.reward_product_slug) &&
      q.discount_percent == null;
    var discount = q.reward_kind === 'discount' &&
      q.reward_product_slug == null && [10,15,20].indexOf(q.discount_percent) !== -1;
    if (!product && !discount)
      throw new Error('Loyalty Bridge reward definition is unavailable.');
    var cart = readCart();
    if (cart.items.some(isReviewReward)) throw new Error('Remove the Review Board reward before selecting a Loyalty Bridge reward.');
    cart.loyalty_reward = {
      token_number: token,
      tier_cost: q.tier_cost,
      reward_kind: q.reward_kind,
      reward_product_slug: product ? q.reward_product_slug : null,
      discount_percent: discount ? q.discount_percent : null
    };
    writeCart(cart);
    return getCartSummary();
  }

  function addItem(product) {
    // Never let ordinary add-to-cart forge a zero-dollar entitlement.
    if (product && (product.kind === 'pj_review_reward' || product.is_review_reward))
      throw new Error('Review rewards must be selected through the verified Review Board.');
    var item = normalizeProduct(product);
    var cart = readCart();

    var existing = cart.items.find(function (x) {
      return x.product_id === item.product_id;
    });

    if (existing) {
      existing.quantity = normalizeQty(existing.quantity) + item.quantity;
      existing.price = item.price;
      existing.square_id = item.square_id || existing.square_id;
      existing.square_url = item.square_url || existing.square_url;
      existing.image = item.image || existing.image;
      existing.category = item.category || existing.category;
      existing.heat_category = item.heat_category || existing.heat_category;
      existing.food_style = item.food_style || existing.food_style;
      existing.best_pairings = item.best_pairings || existing.best_pairings;
    } else {
      cart.items.push(item);
    }

    if (writeCart(cart)) playCashRegister();
    return getCartSummary();
  }

  function removeItem(productId) {
    var cart = readCart();

    cart.items = cart.items.filter(function (item) {
      return item.product_id !== productId;
    });
    if (!cart.items.some(isReviewReward)) {
      try { sessionStorage.removeItem('pj_review_cart_row'); } catch (_) {}
    }
    writeCart(cart);
    return getCartSummary();
  }

  function updateQuantity(productId, quantity) {
    var qty = normalizeQty(quantity);
    var cart = readCart();
    var increased = false;

    cart.items = cart.items.map(function (item) {
      if (item.product_id === productId && !isReviewReward(item)) {
        if (qty > normalizeQty(item.quantity)) increased = true;
        item.quantity = qty;
      }
      return item;
    });

    if (writeCart(cart) && increased) playCashRegister();
    return getCartSummary();
  }

  function increment(productId) {
    var cart = readCart();
    var increased = false;

    cart.items = cart.items.map(function (item) {
      if (item.product_id === productId && !isReviewReward(item)) {
        item.quantity = normalizeQty(item.quantity) + 1;
        increased = true;
      }
      return item;
    });

    if (writeCart(cart) && increased) playCashRegister();
    return getCartSummary();
  }

  function decrement(productId) {
    var cart = readCart();

    cart.items = cart.items.reduce(function (items, item) {
      if (item.product_id === productId && !isReviewReward(item)) {
        var newQty = normalizeQty(item.quantity) - 1;

        if (newQty < 1) {
          return items;
        }

        item.quantity = newQty;
      }

      items.push(item);
      return items;
    }, []);

    writeCart(cart);
    return getCartSummary();
  }

  function clearCart() {
    try {
      sessionStorage.removeItem(CART_KEY);
      notify();
    } catch (e) {}

    return getCartSummary();
  }

  function getItemCount() {
    var cart = readCart();

    return cart.items.reduce(function (sum, item) {
      return sum + normalizeQty(item.quantity);
    }, 0);
  }

  function getSubtotal() {
    var cart = readCart();

    return money(cart.items.reduce(function (sum, item) {
      return sum + (isReviewReward(item) ? 0 :
        money(item.price) * normalizeQty(item.quantity));
    }, 0));
  }

  var ITEM_PURCHASE_ACHIEVEMENT_TIERS = [
    {
      threshold: 3,
      name: 'Lincoln Wheat Penny',
      image: 'bottle-purchase-coins/badge-coin-penny-obverse.png',
      catchphrase: 'This Makes Sense'
    },
    {
      threshold: 5,
      name: 'Buffalo Nickel',
      image: 'bottle-purchase-coins/badge-coin-nickel-obverse.png',
      catchphrase: '5 Alive'
    },
    {
      threshold: 6,
      name: 'Mercury Dime',
      image: 'bottle-purchase-coins/badge-coin-dime-obverse.png',
      catchphrase: 'Six-Pack of Legends'
    },
    {
      threshold: 7,
      name: 'Standing Liberty Quarter',
      image: 'bottle-purchase-coins/badge-coin-quarter-obverse.png',
      catchphrase: 'Quarter Past Seven'
    },
    {
      threshold: 8,
      name: 'Walking Liberty Half Dollar',
      image: 'bottle-purchase-coins/badge-coin-half-dollar-obverse.png',
      catchphrase: 'Eight to Appreciate'
    },
    {
      threshold: 9,
      name: 'Peace Dollar',
      image: 'bottle-purchase-coins/badge-coin-peace-dollar-obverse.png',
      catchphrase: 'Peace Is With You'
    }
  ];

  var PURCHASE_PROGRESS_BADGE_TIERS = [
    {
      threshold: 10,
      name: "Fill 'Er Up",
      image: 'purchase-progress/badge-purchase-progress-fuel.png',
      catchphrase: "Fill 'Er Up"
    },
    {
      threshold: 25,
      name: 'Speakeasy',
      image: 'purchase-progress/badge-purchase-progress-spirits.png',
      catchphrase: 'Speakeasy'
    },
    {
      threshold: 40,
      name: 'Sauce Director',
      image: 'purchase-progress/badge-purchase-progress-movies.png',
      catchphrase: 'Sauce Director'
    },
    {
      threshold: 50,
      name: 'Broadcast',
      image: 'purchase-progress/badge-purchase-progress-radio.png',
      catchphrase: 'Broadcast'
    },
    {
      threshold: 60,
      name: 'Market Run',
      image: 'purchase-progress/badge-purchase-progress-groceries.png',
      catchphrase: 'Market Run'
    },
    {
      threshold: 70,
      name: 'Free Shipping',
      image: 'purchase-progress/badge-purchase-progress-free-shipping.png',
      catchphrase: 'Free Shipping'
    },
    {
      threshold: 80,
      name: 'Distance Rider',
      image: 'purchase-progress/badge-purchase-progress-taxi.png',
      catchphrase: 'Distance Rider'
    },
    {
      threshold: 90,
      name: 'Rock Like a Doc',
      image: 'purchase-progress/badge-purchase-progress-doctor.png',
      catchphrase: 'Rock Like a Doc'
    },
    {
      threshold: 100,
      name: 'There Goes the House',
      image: 'purchase-progress/badge-purchase-progress-mortgage.png',
      catchphrase: 'There Goes the House'
    },
    {
      threshold: 125,
      name: 'Hot Sauce Over a Yacht',
      image: 'purchase-progress/badge-purchase-progress-boat.png',
      catchphrase: 'Hot Sauce Over a Yacht'
    }
  ];

  var HEAT_BADGE_TIERS = [
    { threshold: 5, level: 1, label: 'L1' },
    { threshold: 10, level: 2, label: 'L2' },
    { threshold: 15, level: 3, label: 'L3' }
  ];

  var FOOD_CATEGORY_BADGE_THRESHOLD = 5;

  var FOOD_CATEGORY_RULES = [
    {
      key: 'asian',
      name: 'Asian',
      image: 'food/badge-food-asian.png',
      keywords: ['asian', 'sushi', 'rice bowl', 'stir fry', 'noodles', 'soy', 'teriyaki']
    },
    {
      key: 'bbq-dry-rubs',
      name: 'BBQ / Dry Rubs',
      image: 'food/badge-food-bbq-dry-rubs.png',
      keywords: ['bbq', 'barbecue', 'dry rub', 'ribs', 'brisket', 'pulled pork', 'smoked']
    },
    {
      key: 'caribbean',
      name: 'Caribbean',
      image: 'food/badge-food-caribbean.png',
      keywords: ['caribbean', 'tropical', 'jerk', 'pineapple', 'mango']
    },
    {
      key: 'chicken-wings',
      name: 'Chicken Wings',
      image: 'food/badge-food-chicken-wings.png',
      keywords: ['wing', 'wings', 'buffalo chicken', 'buffalo dip']
    },
    {
      key: 'condiments',
      name: 'Condiments',
      image: 'food/badge-food-condiments.png',
      keywords: ['condiment', 'ketchup', 'mustard', 'burger', 'hot dog', 'sandwich']
    },
    {
      key: 'eggs-breakfast',
      name: 'Eggs / Breakfast',
      image: 'food/badge-food-eggs-breakfast.png',
      keywords: ['egg', 'eggs', 'breakfast', 'breakfast burrito', 'breakfast sandwich', 'home fries']
    },
    {
      key: 'fruit',
      name: 'Fruit',
      image: 'food/badge-food-fruit.png',
      keywords: ['fruit', 'fruity', 'tropical', 'peach', 'pineapple', 'papaya', 'mango']
    },
    {
      key: 'garlic',
      name: 'Garlic',
      image: 'food/badge-food-garlic.png',
      keywords: ['garlic']
    },
    {
      key: 'indian',
      name: 'Indian',
      image: 'food/badge-food-indian.png',
      keywords: ['indian', 'curry', 'tikka', 'masala']
    },
    {
      key: 'mexican',
      name: 'Mexican',
      image: 'food/badge-food-mexican.png',
      keywords: ['mexican', 'taco', 'tacos', 'quesadilla', 'burrito', 'enchilada', 'guacamole']
    },
    {
      key: 'olive-oil-vinegar',
      name: 'Olive Oil & Vinegar',
      image: 'food/badge-food-olive-oil-vinegar.png',
      keywords: ['olive oil', 'vinegar', 'balsamic', 'mediterranean']
    },
    {
      key: 'seasonings',
      name: 'Seasonings',
      image: 'food/badge-food-seasonings.png',
      keywords: ['seasoning', 'spg', 'rub', 'dry rub']
    },
    {
      key: 'shore-dinners',
      name: 'Shore Dinners',
      image: 'food/badge-food-shore-dinners.png',
      keywords: ['oyster', 'oysters', 'clam', 'clams', 'lobster', 'seafood', 'fish', 'shore dinner']
    },
    {
      key: 'snacks',
      name: 'Snacks',
      image: 'food/badge-food-snacks.png',
      keywords: ['snack', 'chips', 'pretzel', 'popcorn']
    },
    {
      key: 'verde',
      name: 'Verde',
      image: 'food/badge-food-verde.png',
      keywords: ['verde', 'green sauce', 'tomatillo']
    }
  ];

  var CELESTIAL_MONTHS = [
    { slug: 'capricorn', name: 'Capricorn' },
    { slug: 'aquarius', name: 'Aquarius' },
    { slug: 'pisces', name: 'Pisces' },
    { slug: 'aries', name: 'Aries' },
    { slug: 'taurus', name: 'Taurus' },
    { slug: 'gemini', name: 'Gemini' },
    { slug: 'cancer', name: 'Cancer' },
    { slug: 'leo', name: 'Leo' },
    { slug: 'virgo', name: 'Virgo' },
    { slug: 'libra', name: 'Libra' },
    { slug: 'scorpio', name: 'Scorpio' },
    { slug: 'sagittarius', name: 'Sagittarius' }
  ];

  var MONTH_LABELS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  function getHighestEarnedTier(value, tiers) {
    var earned = null;

    tiers.forEach(function (tier) {
      if (value >= tier.threshold) {
        earned = tier;
      }
    });

    return earned;
  }

  function getNextTier(value, tiers) {
    return tiers.find(function (tier) {
      return value < tier.threshold;
    }) || null;
  }

  function makeProgressModel(options) {
    var current = Number(options.current || 0);
    var tiers = options.tiers || [];
    var category = options.category || '';
    var type = options.type || '';
    var label = options.label || '';
    var imageBuilder = options.imageBuilder || null;
    var emptyMessage = options.emptyMessage || '';
    var earnedMessageBuilder = options.earnedMessageBuilder || null;
    var brewingMessageBuilder = options.brewingMessageBuilder || null;

    var earned = getHighestEarnedTier(current, tiers);
    var next = getNextTier(current, tiers);

    function decorateTier(tier) {
      if (!tier) return null;

      var decorated = {};
      Object.keys(tier).forEach(function (key) {
        decorated[key] = tier[key];
      });

      decorated.type = type;
      decorated.category = category;
      decorated.label = label;

      if (!decorated.image && imageBuilder) {
        decorated.image = imageBuilder(decorated);
      }

      return decorated;
    }

    var earnedDecorated = decorateTier(earned);
    var nextDecorated = decorateTier(next);

    return {
      type: type,
      category: category,
      label: label,
      current: current,
      earned: earnedDecorated,
      next: nextDecorated,
      remaining: next ? Math.max(0, money(next.threshold - current)) : 0,
      is_complete: !!earnedDecorated && !nextDecorated,
      unlocked_message: earnedDecorated && earnedMessageBuilder
        ? earnedMessageBuilder(current, earnedDecorated, nextDecorated)
        : '',
      brewing_message: nextDecorated && brewingMessageBuilder
        ? brewingMessageBuilder(current, earnedDecorated, nextDecorated)
        : (current ? '' : emptyMessage)
    };
  }

  function getItemPurchaseAchievementProgress(itemCount) {
    return makeProgressModel({
      type: 'item_purchase_achievement',
      label: 'Item Purchase Achievement',
      current: itemCount,
      tiers: ITEM_PURCHASE_ACHIEVEMENT_TIERS,
      emptyMessage: 'Add 3 items to unlock your first Item Purchase Achievement.',
      earnedMessageBuilder: function (current, earned, next) {
        if (!next) return earned.name + ' ready. Top item purchase tier reached.';
        return earned.name + ' unlocked for this transaction.';
      },
      brewingMessageBuilder: function (current, earned, next) {
        var remaining = next.threshold - current;
        if (!current) return 'Add 3 items to unlock your first Item Purchase Achievement.';
        if (remaining === 1) return 'One more item earns you the ' + next.name + '.';
        return remaining + ' items away from ' + next.name + '.';
      }
    });
  }

  function getPurchaseProgressBadgeProgress(subtotal) {
    subtotal = money(subtotal);

    return makeProgressModel({
      type: 'purchase_progress_badge',
      label: 'Purchase Progress Badge',
      current: subtotal,
      tiers: PURCHASE_PROGRESS_BADGE_TIERS,
      emptyMessage: 'Start your lineup to begin Purchase Progress Badge progress.',
      earnedMessageBuilder: function (current, earned, next) {
        if (!next) return earned.name + ' unlocked. Top purchase progress tier reached.';
        return earned.name + ' unlocked for this transaction.';
      },
      brewingMessageBuilder: function (current, earned, next) {
        if (!current) return 'Start your lineup to begin Purchase Progress Badge progress.';
        return '$' + money(next.threshold - current).toFixed(2) + ' away from ' + next.name + '.';
      }
    });
  }

  function getHeatCounts(items) {
    var counts = {};

    items.forEach(function (item) {
      var heat = String(item.heat_category || '').trim();
      if (!heat) return;

      var key = slugify(heat);

      if (!counts[key]) {
        counts[key] = {
          key: key,
          name: heat,
          count: 0
        };
      }

      counts[key].count += normalizeQty(item.quantity);
    });

    return counts;
  }

  function buildHeatTier(category, tier) {
    return {
      threshold: tier.threshold,
      name: category.name + ' Heat ' + tier.label,
      level: tier.level,
      label: tier.label,
      image: 'heat/' + (tier.level === 1 ? 'badge-' : 'L' + tier.level + '-badge-') + category.key + '.png'
    };
  }

  function getHeatBadgeProgress(items) {
    var counts = getHeatCounts(items);
    var models = [];

    Object.keys(counts).forEach(function (key) {
      var category = counts[key];

      var tiers = HEAT_BADGE_TIERS.map(function (tier) {
        return buildHeatTier(category, tier);
      });

      models.push(makeProgressModel({
        type: 'heat_badge',
        category: category.key,
        label: 'Heat Badge',
        current: category.count,
        tiers: tiers,
        emptyMessage: '',
        earnedMessageBuilder: function (current, earned, next) {
          return earned.name + ' unlocked for this transaction.';
        },
        brewingMessageBuilder: function (current, earned, next) {
          var remaining = next.threshold - current;
          if (remaining === 1) return 'One more ' + category.name + ' item moves you toward ' + next.name + '.';
          return remaining + ' ' + category.name + ' items away from ' + next.name + '.';
        }
      }));
    });

    return models;
  }

  function productTextForFoodMatching(item) {
    return [
      item.category,
      item.food_style,
      item.best_pairings,
      item.product_name
    ].join(' ').toLowerCase();
  }

  function getFoodCounts(items) {
    var counts = {};

    FOOD_CATEGORY_RULES.forEach(function (rule) {
      counts[rule.key] = {
        rule: rule,
        count: 0
      };
    });

    items.forEach(function (item) {
      var text = productTextForFoodMatching(item);
      var qty = normalizeQty(item.quantity);

      FOOD_CATEGORY_RULES.forEach(function (rule) {
        var matches = rule.keywords.some(function (keyword) {
          return text.indexOf(keyword.toLowerCase()) !== -1;
        });

        if (matches) {
          counts[rule.key].count += qty;
        }
      });
    });

    return counts;
  }

  function getFoodCategoryBadgeProgress(items) {
    var counts = getFoodCounts(items);
    var models = [];

    Object.keys(counts).forEach(function (key) {
      var entry = counts[key];
      var rule = entry.rule;
      var count = entry.count;

      if (count <= 0) return;

      models.push(makeProgressModel({
        type: 'food_category_badge',
        category: rule.key,
        label: 'Food Category Badge',
        current: count,
        tiers: [{
          threshold: FOOD_CATEGORY_BADGE_THRESHOLD,
          name: rule.name,
          image: rule.image
        }],
        emptyMessage: '',
        earnedMessageBuilder: function () {
          return rule.name + ' badge unlocked for this transaction.';
        },
        brewingMessageBuilder: function (current, earned, next) {
          var remaining = next.threshold - current;
          if (remaining === 1) return 'One more qualifying item moves you toward the ' + rule.name + ' badge.';
          return remaining + ' qualifying items away from the ' + rule.name + ' badge.';
        }
      }));
    });

    return models;
  }

  function getCelestialBadgeCard(itemCount) {
    if (!itemCount) return null;

    var now = new Date();
    var monthIndex = now.getMonth();
    var year = now.getFullYear();
    var celestial = CELESTIAL_MONTHS[monthIndex];

    if (!celestial) return null;

    var monthLabel = MONTH_LABELS[monthIndex] || '';
    var badgeName = celestial.name + ' Badge';

    return {
      type: 'celestial_badge',
      category: celestial.slug,
      label: 'Celestial Badge',
      name: badgeName,
      // 2026 art sits in the main folder; each later year has its own.
      image: 'celestial/' + (year > 2026 ? 'badges-celestial-' + year + '/' : '') +
        'badge-celestial-' + celestial.slug + '-' + year + '.png',
      message: monthLabel + ' · ' + year + ' monthly Celestial Badge unlocked for this purchase.',
      current: 1,
      threshold: 1,
      percent: 100,
      state: 'unlocked'
    };
  }

  function sortBrewingByClosest(a, b) {
    return Number(a.remaining || 999999) - Number(b.remaining || 999999);
  }

  function toUnlockedCard(progress) {
    if (!progress || !progress.earned) return null;

    return {
      type: progress.type,
      category: progress.category,
      label: progress.label,
      name: progress.earned.name,
      image: progress.earned.image || '',
      message: progress.unlocked_message || progress.earned.catchphrase || 'Unlocked for this transaction.',
      current: progress.current,
      threshold: progress.earned.threshold,
      percent: 100,
      state: 'unlocked'
    };
  }

  function toBrewingCard(progress) {
    if (!progress || !progress.next) return null;

    return {
      type: progress.type,
      category: progress.category,
      label: progress.label,
      name: progress.next.name,
      image: progress.next.image || '',
      message: progress.brewing_message || 'Keep building your lineup.',
      current: progress.current,
      threshold: progress.next.threshold,
      remaining: progress.remaining,
      percent: progress.next.threshold
        ? Math.max(0, Math.min(100, Math.round((progress.current / progress.next.threshold) * 100)))
        : 0,
      state: 'brewing'
    };
  }

  function getBadgeProgressModel(cart, subtotal, itemCount) {
    cart = cart || readCart();

    var accountContext = lifetimeContext || {
      connected: false,
      lifetime_heat_counts: {},
      lifetime_food_counts: {},
      lifetime_badges: []
    };

    var itemPurchase = getItemPurchaseAchievementProgress(itemCount);
    var purchaseProgress = getPurchaseProgressBadgeProgress(subtotal);
    var heatModels = getHeatBadgeProgress(cart.items);
    var foodModels = getFoodCategoryBadgeProgress(cart.items);
    var celestialCard = getCelestialBadgeCard(itemCount);

    var unlocked = [];
    var brewing = [];

    [
      itemPurchase,
      purchaseProgress
    ].forEach(function (model) {
      var unlockedCard = toUnlockedCard(model);
      var brewingCard = toBrewingCard(model);

      if (unlockedCard) unlocked.push(unlockedCard);
      if (brewingCard) brewing.push(brewingCard);
    });

    if (celestialCard) {
      unlocked.push(celestialCard);
    }

    heatModels.forEach(function (model) {
      var unlockedCard = toUnlockedCard(model);
      if (unlockedCard) unlocked.push(unlockedCard);
    });

    var heatBrewingCandidates = heatModels
      .map(toBrewingCard)
      .filter(Boolean)
      .sort(sortBrewingByClosest);

    if (heatBrewingCandidates.length) {
      brewing.push(heatBrewingCandidates[0]);
    }

    foodModels.forEach(function (model) {
      var unlockedCard = toUnlockedCard(model);
      if (unlockedCard) unlocked.push(unlockedCard);
    });

    var foodBrewingCandidates = foodModels
      .map(toBrewingCard)
      .filter(Boolean)
      .sort(sortBrewingByClosest);

    if (foodBrewingCandidates.length) {
      brewing.push(foodBrewingCandidates[0]);
    }

    return {
      account_connected: !!accountContext.connected,
      unlocked: unlocked,
      brewing: brewing,
      raw: {
        celestial_badge: celestialCard,
        item_purchase_achievement: itemPurchase,
        purchase_progress_badge: purchaseProgress,
        heat_badges: heatModels,
        food_category_badges: foodModels
      }
    };
  }

  function getCartSummary() {
    var cart = readCart();
    var subtotal = getSubtotal();
    var itemCount = getItemCount();
    // The reward counts as a visible cart item, but not as a purchased item,
    // badge milestone, discountable merchandise or payable subtotal.
    var paidCart = {items: cart.items.filter(function(item){return !isReviewReward(item);})};
    var paidItemCount = paidCart.items.reduce(function(total,item){
      return total + normalizeQty(item.quantity);
    },0);
    var badgeProgress = getBadgeProgressModel(paidCart, subtotal, paidItemCount);

    return {
      items: cart.items,
      item_count: itemCount,
      paid_item_count: paidItemCount,
      loyalty_reward: cart.loyalty_reward || null,
      subtotal: subtotal,
      subtotal_display: '$' + subtotal.toFixed(2),

      celestial_badge: badgeProgress.raw.celestial_badge,
      item_purchase_achievement_progress: badgeProgress.raw.item_purchase_achievement,
      purchase_progress_badge_progress: badgeProgress.raw.purchase_progress_badge,
      heat_badge_progress: badgeProgress.raw.heat_badges,
      food_category_badge_progress: badgeProgress.raw.food_category_badges,
      badge_progress: badgeProgress,

      bottle_coin_progress: legacyBottleAlias(badgeProgress.raw.item_purchase_achievement),
      check_total_progress: legacyCheckTotalAlias(badgeProgress.raw.purchase_progress_badge)
    };
  }

  function legacyBottleAlias(progress) {
    if (!progress) return null;

    return {
      current_count: progress.current,
      earned: progress.earned,
      next: progress.next,
      remaining: progress.remaining,
      message: progress.next ? progress.brewing_message : progress.unlocked_message
    };
  }

  function legacyCheckTotalAlias(progress) {
    if (!progress) return null;

    return {
      current_total: progress.current,
      earned: progress.earned,
      next: progress.next,
      remaining: progress.remaining,
      message: progress.next ? progress.brewing_message : progress.unlocked_message
    };
  }

  function setLifetimeContext(context) {
    lifetimeContext = context || null;
    notify();
    return getCartSummary();
  }

  function getProductFromElement(el) {
    if (!el) return null;

    return {
      product_id: el.dataset.productId || el.dataset.slug,
      slug: el.dataset.slug || el.dataset.productId,
      product_name: el.dataset.productName || el.dataset.name,
      brand: el.dataset.brand,
      price: el.dataset.price,
      square_id: el.dataset.squareId,
      square_url: el.dataset.squareUrl,
      image: el.dataset.image,
      quantity: el.dataset.quantity || 1,
      category: el.dataset.category,
      heat_category: el.dataset.heatCategory,
      food_style: el.dataset.foodStyle,
      best_pairings: el.dataset.bestPairings
    };
  }


  function bottleCoinShoppingSessionId() {
    var key = 'pj_bottle_coin_shopping_session_id';
    try {
      var existing = sessionStorage.getItem(key);
      if (existing && /^[0-9a-f]{8}-[0-9a-f-]{27,}$/.test(existing)) return existing;
      var created = (window.crypto && typeof window.crypto.randomUUID === 'function')
        ? window.crypto.randomUUID()
        : [Date.now().toString(16).padStart(8, '0'), '0000', '4000', '8000',
          Math.floor(Math.random() * 0xffffffffffff).toString(16).padStart(12, '0')].join('-');
      sessionStorage.setItem(key, created);
      return created;
    } catch (error) {
      return (window.crypto && typeof window.crypto.randomUUID === 'function')
        ? window.crypto.randomUUID()
        : '00000000-0000-4000-8000-000000000001';
    }
  }

  function makeCheckoutRequestId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }

    return [
      Date.now().toString(36),
      Math.random().toString(36).slice(2),
      Math.random().toString(36).slice(2)
    ].join('-');
  }

  function startCheckout() {
    // One Pepper Junction checkout pathway for paid merchandise and $0 rewards.
    // The deployed service validates the reward against authenticated ownership.
    // Local Dev is routed to the isolated Testing Sandbox, never Production.
    var summary = getCartSummary();
    var reward = getReviewReward();
    var loyalty = summary.loyalty_reward;
    if (loyalty && (reward || !Number.isInteger(loyalty.token_number) ||
        loyalty.token_number < 1 || loyalty.token_number > 15)) {
      return Promise.reject(new Error('Loyalty Bridge selection is not available for this checkout.'));
    }
    if ((reward || loyalty) && !summary.paid_item_count) {
      return Promise.reject(new Error('A paid item is required to redeem a reward.'));
    }

    if (!summary.items.length) {
      return Promise.reject(new Error('Your cart is empty.'));
    }

    if (checkoutInFlight) {
      return Promise.reject(new Error('Checkout is already opening.'));
    }

    checkoutInFlight = true;

    var payload = {
      checkout_request_id: makeCheckoutRequestId(),
      shopping_session_id: bottleCoinShoppingSessionId(),
      checkout_timezone: (function () {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; }
        catch (_) { return null; }
      })(),
      items: summary.items.map(function (item) {
        if (isReviewReward(item)) {
          return {
            kind: 'pj_review_reward',
            product_id: item.product_id,
            reward_row_number: item.reward_row_number,
            reward_product_slug: item.reward_product_slug,
            quantity: 1, price: 0
          };
        }
        return {
          product_id: item.product_id,
          quantity: normalizeQty(item.quantity)
        };
      })
    };
    // The user's session only enables a server verification. It cannot
    // authorize a discount or change Square prices.
    var authorize = Promise.resolve(null);
    if (reward || loyalty) {
      var auth = window.PJAuth;
      if (!auth || !auth.enabled || !auth.client) {
        checkoutInFlight = false;
        return Promise.reject(new Error('Sign in to redeem your reward.'));
      }
      authorize = auth.verifiedUser().then(function(user) {
        if (!user) throw new Error('Sign in to redeem your reward.');
        return auth.client.auth.getSession();
      }).then(function(result) {
        var token = result && result.data && result.data.session &&
          result.data.session.access_token;
        if (!token) throw new Error('Reward session expired. Please sign in again.');
        return token;
      });
      if (reward) payload.review_reward = {
        row_number: reward.reward_row_number,
        selected_product_slug: reward.reward_product_slug
      };
      if (loyalty) payload.loyalty_reward = {token_number:loyalty.token_number};
    }

    return authorize.then(function(token) { return fetch(CHECKOUT_ENDPOINT, {
      method: 'POST',
      headers: Object.assign({'Content-Type': 'application/json'},
        token ? {'Authorization': 'Bearer ' + token} : {}),

      cache: 'no-store',
      credentials: 'omit',
      body: JSON.stringify(payload)
    }); })
      .then(function (response) {
        return response.json()
          .catch(function () {
            return {};
          })
          .then(function (data) {
            if (!response.ok) {
              throw new Error(data.error || 'Checkout could not be opened.');
            }

            if (!data.checkout_url) {
              throw new Error('Square checkout URL was not returned.');
            }

            return data;
          });
      })
      .then(function (data) {
        // Keep cart intact until the post-payment return confirms this Square order.
        try {
          if (data.square_order_id) {
            sessionStorage.setItem('pj_checkout_pending', JSON.stringify({
              order_id: data.square_order_id,
              cart_snapshot: sessionStorage.getItem(CART_KEY),
              reward_row_number: reward ? reward.reward_row_number : null,
              loyalty_token_number: loyalty ? loyalty.token_number : null
            }));
          }
        } catch (_) {}
        window.location.assign(data.checkout_url);
        return data;
      })
      .catch(function (error) {
        checkoutInFlight = false;
        throw error;
      });
  }

  window.PJCart = {
    key: CART_KEY,
    event: CART_EVENT,

    read: readCart,
    write: writeCart,
    clear: clearCart,

    addItem: addItem,
    removeItem: removeItem,
    updateQuantity: updateQuantity,
    increment: increment,
    decrement: decrement,

    getItemCount: getItemCount,
    getSubtotal: getSubtotal,
    getSummary: getCartSummary,
    setReviewReward: setReviewReward,
    getReviewReward: getReviewReward,
    selectLoyaltyReward: selectLoyaltyReward,
    getLoyaltyReward: getLoyaltyReward,
    getLoyaltyDisplay: getLoyaltyDisplay,
    clearLoyaltyReward: clearLoyaltyReward,
    startCheckout: startCheckout,

    getCelestialBadgeCard: getCelestialBadgeCard,
    getItemPurchaseAchievementProgress: getItemPurchaseAchievementProgress,
    getPurchaseProgressBadgeProgress: getPurchaseProgressBadgeProgress,
    getHeatBadgeProgress: getHeatBadgeProgress,
    getFoodCategoryBadgeProgress: getFoodCategoryBadgeProgress,
    getBadgeProgressModel: getBadgeProgressModel,

    setLifetimeContext: setLifetimeContext,
    getProductFromElement: getProductFromElement,

    getBottleCoinProgress: getItemPurchaseAchievementProgress,
    getCheckTotalProgress: getPurchaseProgressBadgeProgress
  };

  notify();

  // Prepare the small sound on touch-first devices; desktop remains lazy.
  try {
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
      prepareCashRegister();
    }
  } catch (_) {}

})();
