/* ==========================================================================
   安心居家照護管理平台 — script.js
   本階段僅處理：培雅管理端登入 Modal 與假密碼驗證
   ========================================================================== */

(function () {
  'use strict';

  /* ------------------------------------------------------------------
     Prototype 設定
     ------------------------------------------------------------------
     目前沒有後端，密碼直接寫在前端，僅供展示用。
     未來接上後端驗證時，只需替換 verifyPassword()。
     ------------------------------------------------------------------ */
  var CONFIG = {
    adminPassword: '1234',      // Prototype 假密碼
    adminHomeUrl: 'peiya.html', // 驗證成功後前往的頁面
    redirectDelay: 420          // 顯示成功狀態後的延遲（ms）
  };

  /* ------------------------------------------------------------------
     元素
     ------------------------------------------------------------------ */
  var modal = document.getElementById('adminModal');
  var openBtn = document.getElementById('adminLoginBtn');

  // 登入頁以外的頁面（nurse.html / peiya.html）不需要執行以下邏輯
  if (!modal || !openBtn) { return; }

  var dialog = modal.querySelector('.modal__dialog');
  var form = document.getElementById('adminForm');
  var input = document.getElementById('adminPassword');
  var field = document.getElementById('passwordField');
  var toggleBtn = document.getElementById('togglePassword');
  var errorText = document.getElementById('passwordError');
  var successText = document.getElementById('passwordSuccess');
  var submitBtn = document.getElementById('adminSubmitBtn');
  var closeTargets = modal.querySelectorAll('[data-close-modal]');

  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
  var isOpen = false;
  var isSubmitting = false;
  var lastFocused = null;
  var savedScrollY = 0;

  /* ------------------------------------------------------------------
     狀態訊息
     ------------------------------------------------------------------ */
  function clearMessages() {
    errorText.hidden = true;
    successText.hidden = true;
    field.classList.remove('is-error');
    input.removeAttribute('aria-invalid');
  }

  // 顯示錯誤訊息
  function showError() {
    successText.hidden = true;
    errorText.hidden = false;
    field.classList.add('is-error');
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    input.select();
  }

  // 顯示成功訊息
  function showSuccess() {
    errorText.hidden = true;
    field.classList.remove('is-error');
    input.removeAttribute('aria-invalid');
    successText.hidden = false;
  }

  /* ------------------------------------------------------------------
     捲動鎖定（Modal 開啟期間）
     ------------------------------------------------------------------ */
  function lockScroll() {
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    var scrollbar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (scrollbar > 0) {
      document.body.style.paddingRight = scrollbar + 'px';
    }
  }

  // 視窗關了，頁面恢復可以捲
  function unlockScroll() {
    document.body.style.overflow = '';
    document.body.style.paddingRight = '';
    window.scrollTo(0, savedScrollY);
  }

  /* ------------------------------------------------------------------
     開啟 / 關閉 Modal
     ------------------------------------------------------------------ */
  function openModal() {
    if (isOpen) { return; }
    isOpen = true;
    lastFocused = document.activeElement;

    resetForm();
    modal.hidden = false;
    lockScroll();

    // 下一個影格加上 class，讓 CSS transition 生效
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        modal.classList.add('is-open');
      });
    });

    openBtn.setAttribute('aria-expanded', 'true');

    // 自動 focus 密碼欄位
    window.setTimeout(function () {
      input.focus();
    }, 60);

    document.addEventListener('keydown', onKeydown);
  }

  // 關掉視窗（送出中不給關）
  function closeModal() {
    if (!isOpen || isSubmitting) { return; }
    isOpen = false;

    modal.classList.remove('is-open');
    document.removeEventListener('keydown', onKeydown);
    openBtn.setAttribute('aria-expanded', 'false');

    window.setTimeout(function () {
      modal.hidden = true;
      unlockScroll();
      resetForm();
      if (lastFocused && typeof lastFocused.focus === 'function') {
        lastFocused.focus();
      }
    }, 180);
  }

  // 表單清空
  function resetForm() {
    form.reset();
    clearMessages();
    setPasswordVisible(false);
    input.disabled = false;
    submitBtn.disabled = false;
    submitBtn.textContent = '登入';
  }

  /* ------------------------------------------------------------------
     顯示 / 隱藏密碼
     ------------------------------------------------------------------ */
  function setPasswordVisible(visible) {
    input.type = visible ? 'text' : 'password';
    toggleBtn.classList.toggle('is-visible', visible);
    toggleBtn.setAttribute('aria-pressed', visible ? 'true' : 'false');
    toggleBtn.setAttribute('aria-label', visible ? '隱藏密碼' : '顯示密碼');
  }

  /* ------------------------------------------------------------------
     鍵盤：Esc 關閉、Tab 焦點鎖在 Modal 內
     ------------------------------------------------------------------ */
  function onKeydown(event) {
    if (event.key === 'Escape' || event.key === 'Esc') {
      event.preventDefault();
      closeModal();
      return;
    }

    if (event.key !== 'Tab') { return; }

    var items = Array.prototype.filter.call(
      dialog.querySelectorAll(FOCUSABLE),
      function (el) { return el.offsetParent !== null; }
    );
    if (!items.length) { return; }

    var first = items[0];
    var last = items[items.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /* ------------------------------------------------------------------
     密碼驗證（未來改接後端時只需替換這裡）
     ------------------------------------------------------------------ */
  function verifyPassword(value) {
    return value === CONFIG.adminPassword;
  }

  // 按送出
  function handleSubmit(event) {
    event.preventDefault();
    if (isSubmitting) { return; }

    var value = input.value.trim();

    if (!verifyPassword(value)) {
      showError();
      return;
    }

    isSubmitting = true;
    showSuccess();
    input.disabled = true;
    submitBtn.disabled = true;
    submitBtn.textContent = '登入中…';

    window.setTimeout(function () {
      window.location.href = CONFIG.adminHomeUrl;
    }, CONFIG.redirectDelay);
  }

  /* ------------------------------------------------------------------
     事件綁定
     ------------------------------------------------------------------ */
  openBtn.setAttribute('aria-haspopup', 'dialog');
  openBtn.setAttribute('aria-expanded', 'false');
  openBtn.setAttribute('aria-controls', 'adminModal');

  openBtn.addEventListener('click', openModal);

  Array.prototype.forEach.call(closeTargets, function (el) {
    el.addEventListener('click', closeModal);
  });

  form.addEventListener('submit', handleSubmit);

  // 輸入時清除錯誤提示（Enter 由 form submit 處理）
  input.addEventListener('input', function () {
    if (!errorText.hidden) { clearMessages(); }
  });

  toggleBtn.addEventListener('click', function () {
    var willShow = input.type === 'password';
    setPasswordVisible(willShow);
    input.focus();
  });
})();
