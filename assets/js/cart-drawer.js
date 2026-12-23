/**
 * cart-drawer.js
 * Pepper Junction — Mini Cart Drawer v1.1
 *
 * Requires:
 * - assets/js/cart-engine.js loaded first
 *
 * Responsibilities:
 * - Inject cart icon/button into existing site header
 * - Create mini cart drawer markup
 * - Render current cart items
 * - Show total item count
 * - Show lightweight badge teaser messages
 * - Provide Continue Shopping, View Full Cart, Checkout Now actions
 *
 * Does NOT:
 * - Own cart math
 * - Own checkout bridge
 * - Talk to Square
 * - Talk to Supabase
 */

(function () {
  'use strict';

  if (!window.PJCart) {
    console.warn('PJCartDrawer: cart-engine.js must load before cart-drawer.js');
    return;
  }

  var DRAWER_ID = 'pj-cart-drawer';
  var OVERLAY_ID = 'pj-cart-overlay';
  var CART_BUTTON_ID = 'pj-cart-toggle';
  var CART_COUNT_ID = 'pj-cart-count';
  var COMMERCIAL_ENDPOINT = 'https://cdbenwthxhypuuipyjlv.supabase.co/functions/v1/square-commercial-public';


  function syncCommercialPrices() {
    var cart = window.PJCart.read();
    var items = Array.isArray(cart && cart.items) ? cart.items : [];
    var ids = Array.from(new Set(items.filter(function (item) {
      return item && item.kind !== 'pj_review_reward';
    }).map(function (item) {
      return item.product_id;
    }).filter(Boolean)));

    if (!ids.length) return;

    fetch(COMMERCIAL_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      credentials: 'omit',
      body: JSON.stringify({ product_ids: ids })
    })
      .then(function (response) {
        return response.json().then(function (data) {
          if (!response.ok) {
            throw new Error(data.error || 'Unable to refresh Square pricing.');
          }
          return data;
        });
      })
      .then(function (data) {
        var byId = {};

        (Array.isArray(data.items) ? data.items : []).forEach(function (item) {
          if (item && item.product_id) byId[item.product_id] = item;
        });

        var latest = window.PJCart.read();
        var changed = false;

        latest.items.forEach(function (item) {
          // Complimentary reward price is always $0.00 and server-authorized.
          if (item.kind === 'pj_review_reward') return;
          var state = byId[item.product_id];
          if (!state || state.current !== true || state.available !== true) return;

          var price = Number(state.price);
          if (!Number.isFinite(price)) return;

          price = Math.round(price * 100) / 100;

          if (Number(item.price) !== price || item.price_source !== 'square-commercial') {
            item.price = price;
            item.price_source = 'square-commercial';
            changed = true;
          }
        });

        if (changed) {
          window.PJCart.write(latest);
        }
      })
      .catch(function (error) {
        console.warn('PJCartDrawer: Square pricing refresh failed.', error);
      });
  }

  function getCartBasePath() {
    var path = window.location.pathname || '';

    if (path.indexOf('/products/') !== -1) {
      return '../';
    }

    return './';
  }

  function cartPath(value) {
    var raw = String(value || '');

    if (!raw) return '';

    if (
      raw.indexOf('http://') === 0 ||
      raw.indexOf('https://') === 0 ||
      raw.indexOf('//') === 0 ||
      raw.indexOf('data:') === 0 ||
      raw.indexOf('blob:') === 0
    ) {
      return raw;
    }

    raw = raw.replace(/^(\.\.\/|\.\/)+/, '');

    return getCartBasePath() + raw;
  }

  function esc(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatMoney(value) {
    return '$' + Number(value || 0).toFixed(2);
  }

  function init() {
    injectHeaderCartButton();
    injectDrawer();
    bindEvents();
    render();
    syncCommercialPrices();
  }

  function injectHeaderCartButton() {
    if (document.getElementById(CART_BUTTON_ID)) return;

    var headerNav = document.querySelector('.header-nav');

    if (!headerNav) {
      console.warn('PJCartDrawer: .header-nav not found.');
      return;
    }

    var btn = document.createElement('button');

    btn.id = CART_BUTTON_ID;
    btn.className = 'pj-cart-toggle';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Open cart');
    btn.setAttribute('aria-controls', DRAWER_ID);
    btn.setAttribute('aria-expanded', 'false');

    btn.innerHTML =
      '<span class="pj-cart-icon" aria-hidden="true">🛒</span>' +
      '<span class="pj-cart-label">Cart</span>' +
      '<span class="pj-cart-count" id="' + CART_COUNT_ID + '">0</span>';

    headerNav.appendChild(btn);
  }

  function injectDrawer() {
    if (document.getElementById(DRAWER_ID)) return;

    var overlay = document.createElement('div');

    overlay.id = OVERLAY_ID;
    overlay.className = 'pj-cart-overlay';
    overlay.setAttribute('hidden', '');

    var drawer = document.createElement('aside');

    drawer.id = DRAWER_ID;
    drawer.className = 'pj-cart-drawer';
    drawer.setAttribute('aria-hidden', 'true');
    drawer.setAttribute('aria-label', 'Pepper Junction cart drawer');

    drawer.innerHTML =
      '<div class="pj-cart-drawer-head">' +
        '<div>' +
          '<div class="pj-cart-drawer-kicker">Current Lineup</div>' +
          '<div class="pj-cart-drawer-title">Your Cart</div>' +
        '</div>' +
        '<button class="pj-cart-close" type="button" aria-label="Close cart">×</button>' +
      '</div>' +

      '<div class="pj-cart-drawer-body">' +
        '<div class="pj-cart-empty">Your lineup is empty.</div>' +
        '<div class="pj-cart-items"></div>' +

        '<div class="pj-cart-teaser" aria-label="Badge progress preview">' +
          '<div class="pj-cart-teaser-row">' +
            '<img class="pj-cart-teaser-img" id="pj-cart-bottle-img" src="' + cartPath('assets/badges/bottle-purchase-coins/badge-coin-penny-obverse.png') + '" alt="" loading="lazy">' +
            '<span class="pj-cart-teaser-val" id="pj-cart-bottle-teaser">Add 3 items to unlock your first Item-Purchase Coin.</span>' +
          '</div>' +

          '<div class="pj-cart-teaser-row">' +
            '<img class="pj-cart-teaser-img" id="pj-cart-total-img" src="' + cartPath('assets/badges/purchase-progress/badge-purchase-progress-fuel.png') + '" alt="" loading="lazy">' +
            '<span class="pj-cart-teaser-val" id="pj-cart-total-teaser">Start your lineup to begin Purchase Progress.</span>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="pj-cart-drawer-foot">' +
        '<div class="pj-cart-subtotal-row">' +
          '<span>Subtotal</span>' +
          '<strong id="pj-cart-subtotal">$0.00</strong>' +
        '</div>' +

        '<button class="pj-cart-action pj-cart-continue" type="button">Continue Shopping</button>' +
        '<a class="pj-cart-action pj-cart-view" href="' + cartPath('cart-page.html') + '">View Full Cart</a>' +
        '<button class="pj-cart-action pj-cart-checkout" type="button">Checkout Now</button>' +

        '<div class="pj-cart-note">Secure checkout is handled by Square.</div>' +
      '</div>';

    document.body.appendChild(overlay);
    document.body.appendChild(drawer);
  }

  function bindEvents() {
    var toggle = document.getElementById(CART_BUTTON_ID);
    var overlay = document.getElementById(OVERLAY_ID);
    var drawer = document.getElementById(DRAWER_ID);

    if (toggle) {
      toggle.addEventListener('click', function () {
        openDrawer();
      });
    }

    if (overlay) {
      overlay.addEventListener('click', closeDrawer);
    }

    if (drawer) {
      drawer.addEventListener('click', function (e) {
        var closeBtn = e.target.closest('.pj-cart-close');
        var continueBtn = e.target.closest('.pj-cart-continue');
        var checkoutBtn = e.target.closest('.pj-cart-checkout');
        var removeBtn = e.target.closest('[data-cart-remove]');
        var incBtn = e.target.closest('[data-cart-inc]');
        var decBtn = e.target.closest('[data-cart-dec]');

        if (closeBtn || continueBtn) {
          closeDrawer();
          return;
        }

        if (checkoutBtn) {
          handleCheckoutNow();
          return;
        }

        if (removeBtn) {
          window.PJCart.removeItem(
            removeBtn.getAttribute('data-cart-remove')
          );
          return;
        }

        if (incBtn) {
          window.PJCart.increment(
            incBtn.getAttribute('data-cart-inc')
          );
          return;
        }

        if (decBtn) {
          window.PJCart.decrement(
            decBtn.getAttribute('data-cart-dec')
          );
        }
      });
    }

    window.addEventListener(window.PJCart.event, render);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        closeDrawer();
      }
    });
  }

  function openDrawer() {
    var overlay = document.getElementById(OVERLAY_ID);
    var drawer = document.getElementById(DRAWER_ID);
    var toggle = document.getElementById(CART_BUTTON_ID);

    if (overlay) {
      overlay.removeAttribute('hidden');
    }

    if (drawer) {
      drawer.classList.add('open');
      drawer.setAttribute('aria-hidden', 'false');
    }

    if (toggle) {
      toggle.setAttribute('aria-expanded', 'true');
    }

    document.body.classList.add('pj-cart-open');
  }

  function closeDrawer() {
    var overlay = document.getElementById(OVERLAY_ID);
    var drawer = document.getElementById(DRAWER_ID);
    var toggle = document.getElementById(CART_BUTTON_ID);

    if (drawer) {
      drawer.classList.remove('open');
      drawer.setAttribute('aria-hidden', 'true');
    }

    if (toggle) {
      toggle.setAttribute('aria-expanded', 'false');
    }

    if (overlay) {
      overlay.setAttribute('hidden', '');
    }

    document.body.classList.remove('pj-cart-open');
  }

  function render() {
    var summary = window.PJCart.getSummary();

    renderCount(summary);
    renderItems(summary);
    renderSubtotal(summary);
    renderBadgeTeasers(summary);

    if (summary.items.some(function (item) {
      return item.kind !== 'pj_review_reward' && item.price_source !== 'square-commercial';
    })) {
      syncCommercialPrices();
    }
  }

  function renderCount(summary) {
    var countEl = document.getElementById(CART_COUNT_ID);

    if (!countEl) return;

    countEl.textContent = summary.item_count;
    countEl.classList.toggle(
      'has-items',
      summary.item_count > 0
    );
  }

  function renderItems(summary) {
    var drawer = document.getElementById(DRAWER_ID);

    if (!drawer) return;

    var emptyEl = drawer.querySelector('.pj-cart-empty');
    var itemsEl = drawer.querySelector('.pj-cart-items');

    if (!itemsEl || !emptyEl) return;

    if (!summary.items.length && !summary.loyalty_reward) {
      emptyEl.style.display = 'block';
      itemsEl.innerHTML = '';
      return;
    }

    emptyEl.style.display = 'none';

    itemsEl.innerHTML = summary.items.map(function (item) {
      var lineTotal =
        Number(item.price || 0) *
        Number(item.quantity || 1);

      var image = cartPath(item.image || 'assets/PJ-logo.png');

      return (
        '<div class="pj-cart-item" data-product-id="' +
          esc(item.product_id) +
        '">' +

          '<div class="pj-cart-item-img-wrap">' +
            '<img class="pj-cart-item-img" src="' +
              esc(image) +
            '" alt="' +
              esc(item.product_name) +
            '" loading="lazy" onerror="this.src=\'' + cartPath('assets/PJ-logo.png') + '\'">' +
          '</div>' +

          '<div class="pj-cart-item-main">' +
            '<div class="pj-cart-item-name">' +
              esc(item.product_name) +
            '</div>' +

            (
              item.brand
                ? '<div class="pj-cart-item-brand">' +
                    esc(item.brand) +
                  '</div>'
                : ''
            ) +

            '<div class="pj-cart-item-meta">' +
              formatMoney(item.price) +
              ' each' +
            '</div>' +

            '<div class="pj-cart-qty-row">' +
              (item.kind === 'pj_review_reward' ?
                '<span class="pj-cart-qty">1 complimentary · $0.00</span>' :
                '<button class="pj-cart-qty-btn" type="button" data-cart-dec="' +
                  esc(item.product_id) +
                '" aria-label="Decrease quantity">−</button>' +
                '<span class="pj-cart-qty">' + esc(item.quantity) + '</span>' +
                '<button class="pj-cart-qty-btn" type="button" data-cart-inc="' +
                  esc(item.product_id) + '" aria-label="Increase quantity">+</button>') +

              '<button class="pj-cart-remove" type="button" data-cart-remove="' +
                esc(item.product_id) +
              '">🗑 Remove</button>' +
            '</div>' +
          '</div>' +

          '<div class="pj-cart-line-total">' +
            formatMoney(lineTotal) +
          '</div>' +
        '</div>'
      );
    }).join('');
    if(summary.loyalty_reward){
      var r=window.PJCart.getLoyaltyDisplay();
      itemsEl.insertAdjacentHTML('beforeend',
        '<div class="pj-cart-item">' +
          '<div class="pj-cart-item-img-wrap"><img class="pj-cart-item-img" src="' + esc(cartPath(r.image)) + '" alt="' + esc(r.name) +
            '" loading="lazy" onerror="this.onerror=null;this.src=\'' + cartPath('assets/PJ-logo.png') + '\'"></div>' +
          '<div class="pj-cart-item-main">' +
            '<div class="pj-cart-item-name">' + esc(r.name) + '</div>' +
            '<div class="pj-cart-item-brand">' + esc(r.brand) + '</div>' +
            '<div class="pj-cart-item-meta">Loyalty Bridge reward · ' + esc(r.credits) + ' credits</div>' +
            '<a class="pj-cart-item-meta" href="' + esc(getCartBasePath()+'cart-page.html') + '">View or remove in cart</a>' +
          '</div>' +
          '<div class="pj-cart-line-total">' + esc(r.price) + '</div>' +
        '</div>');
    }
  }

  function renderSubtotal(summary) {
    var subtotalEl = document.getElementById('pj-cart-subtotal');
    var drawer = document.getElementById(DRAWER_ID);
    var checkoutBtn = drawer ? drawer.querySelector('.pj-cart-checkout') : null;

    if (subtotalEl) {
      subtotalEl.textContent = summary.subtotal_display;
    }

    if (checkoutBtn) {
      checkoutBtn.disabled = (summary.paid_item_count || 0) === 0;
    }
  }

  function renderBadgeTeasers(summary) {
    var itemCoinEl =
      document.getElementById('pj-cart-bottle-teaser');

    var purchaseProgressEl =
      document.getElementById('pj-cart-total-teaser');

    var itemCoinImg =
      document.getElementById('pj-cart-bottle-img');

    var purchaseProgressImg =
      document.getElementById('pj-cart-total-img');

    var badgeBase = cartPath('assets/badges/');

    /*
     * Preferred current names:
     * - item_purchase_coin_progress
     * - purchase_progress
     *
     * Temporary legacy fallbacks remain so this drawer continues
     * working with the existing cart-engine.js until that file is
     * normalized separately.
     */
    var itemCoinProgress =
      summary.item_purchase_coin_progress ||
      summary.bottle_coin_progress;

    var purchaseProgress =
      summary.purchase_progress ||
      summary.check_total_progress;

    if (itemCoinEl && itemCoinProgress) {
      var itemCoinBadge =
        itemCoinProgress.next ||
        itemCoinProgress.earned;

      itemCoinEl.textContent =
        itemCoinProgress.message || '';

      if (
        itemCoinImg &&
        itemCoinBadge &&
        itemCoinBadge.image
      ) {
        itemCoinImg.src =
          badgeBase + itemCoinBadge.image;

        itemCoinImg.alt =
          itemCoinBadge.name ||
          'Item-Purchase Coin';
      }
    }

    if (purchaseProgressEl && purchaseProgress) {
      var purchaseProgressBadge =
        purchaseProgress.next ||
        purchaseProgress.earned;

      purchaseProgressEl.textContent =
        purchaseProgress.message || '';

      if (
        purchaseProgressImg &&
        purchaseProgressBadge &&
        purchaseProgressBadge.image
      ) {
        purchaseProgressImg.src =
          badgeBase + purchaseProgressBadge.image;

        purchaseProgressImg.alt =
          purchaseProgressBadge.name ||
          'Purchase Progress Badge';
      }
    }
  }

  function handleCheckoutNow() {
    var summary = window.PJCart.getSummary();
    var drawer = document.getElementById(DRAWER_ID);
    var btn = drawer ? drawer.querySelector('.pj-cart-checkout') : null;
    var note = drawer ? drawer.querySelector('.pj-cart-note') : null;

    if (!summary.items.length) {
      openDrawer();
      return;
    }

    // Review redemption needs the authenticated Review Board cart adapter.
    // Paid-only shoppers continue through the existing drawer checkout.
    if ((window.PJCart.getReviewReward && window.PJCart.getReviewReward()) ||
        (window.PJCart.getLoyaltyReward && window.PJCart.getLoyaltyReward())) {
      window.location.assign(getCartBasePath() + 'cart-page.html');
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Opening Square Checkout…';
    }

    if (note) {
      note.textContent = 'Validating your lineup with Square…';
      note.classList.add('active');
    }

    window.PJCart.startCheckout()
      .catch(function (error) {
        console.error('PJCartDrawer: checkout failed.', error);

        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Checkout Now';
        }

        if (note) {
          note.textContent = 'Checkout could not be opened. Please try again.';
          note.classList.add('active');
        }
      });
  }

  document.addEventListener('DOMContentLoaded', init);

  window.PJCartDrawer = {
    init: init,
    open: openDrawer,
    close: closeDrawer,
    render: render
  };
})();
