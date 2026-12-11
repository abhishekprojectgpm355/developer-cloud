(function () {
  'use strict';

  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var USERNAME_RE = /^[a-zA-Z0-9._@-]{3,64}$/;
  var NAME_RE = /^[\p{L}\p{M}' .-]{1,80}$/u;

  function parseMinLength() {
    var policy = document.body.getAttribute('data-pw-policy') || '';
    var match = policy.match(/length\((\d+)\)/i);
    if (match) {
      var n = parseInt(match[1], 10);
      if (!isNaN(n) && n > 0) return n;
    }
    var appName = (document.body.getAttribute('data-app-name') || '').toLowerCase();
    return appName.indexOf('studenthub') !== -1 ? 12 : 8;
  }

  function ensureAlertRegion(form) {
    var existing = form.querySelector('.dc-form-alert');
    if (existing) return existing;
    var el = document.createElement('div');
    el.className = 'dc-alert dc-alert-error dc-form-alert';
    el.setAttribute('role', 'alert');
    el.setAttribute('aria-live', 'assertive');
    el.hidden = true;
    form.insertBefore(el, form.firstChild);
    return el;
  }

  function showFormAlert(form, msg) {
    var el = ensureAlertRegion(form);
    if (!msg) {
      el.hidden = true;
      el.textContent = '';
    } else {
      el.hidden = false;
      el.textContent = '! ' + msg;
    }
  }

  function getFieldErrorEl(input) {
    var id = 'dc-err-' + (input.id || input.name || Math.random().toString(36).slice(2));
    var existing = document.getElementById(id);
    if (existing) return existing;
    var el = document.createElement('div');
    el.id = id;
    el.className = 'dc-field-error';
    el.setAttribute('role', 'alert');
    el.setAttribute('aria-live', 'polite');
    el.hidden = true;
    var anchor = input.closest('.pf-v5-c-input-group') || input;
    anchor.insertAdjacentElement('afterend', el);
    return el;
  }

  function setFieldError(input, message) {
    var errEl = getFieldErrorEl(input);
    if (message) {
      input.classList.add('dc-input-invalid');
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', errEl.id);
      errEl.textContent = '⚠ ' + message;
      errEl.hidden = false;
      return false;
    }
    input.classList.remove('dc-input-invalid');
    input.removeAttribute('aria-invalid');
    if (input.getAttribute('aria-describedby') === errEl.id) {
      input.removeAttribute('aria-describedby');
    }
    errEl.textContent = '';
    errEl.hidden = true;
    return true;
  }

  function attachCapsLockWarning(pwInput) {
    var warn = document.createElement('div');
    warn.className = 'dc-caps-warning';
    warn.setAttribute('role', 'status');
    warn.hidden = true;
    warn.textContent = '⚠ Caps Lock is on';
    var anchor = pwInput.closest('.pf-v5-c-input-group') || pwInput;
    anchor.insertAdjacentElement('afterend', warn);

    function check(e) {
      if (typeof e.getModifierState === 'function') {
        warn.hidden = !e.getModifierState('CapsLock');
      }
    }
    pwInput.addEventListener('keydown', check);
    pwInput.addEventListener('keyup', check);
    pwInput.addEventListener('blur', function () {
      warn.hidden = true;
    });
  }

  function enhancePasswordVisibility(pwInput) {
    var group = pwInput.closest('.pf-v5-c-input-group');
    var existingBtn = group ? group.querySelector('button[aria-label*="password" i]') : null;
    if (existingBtn) {
      existingBtn.setAttribute('aria-pressed', pwInput.type === 'text' ? 'true' : 'false');
      existingBtn.addEventListener('click', function () {
        setTimeout(function () {
          existingBtn.setAttribute('aria-pressed', pwInput.type === 'text' ? 'true' : 'false');
        }, 0);
      });
    }
  }

  function scorePassword(pw, minLen) {
    var lenOk = pw.length >= minLen;
    var hasUpper = /[A-Z]/.test(pw);
    var hasLower = /[a-z]/.test(pw);
    var hasNum = /[0-9]/.test(pw);
    var hasSym = /[^A-Za-z0-9]/.test(pw);
    var classes = (hasUpper ? 1 : 0) + (hasLower ? 1 : 0) + (hasNum ? 1 : 0) + (hasSym ? 1 : 0);

    var score = 0;
    if (pw.length > 0) score += 1;
    if (lenOk) score += 1;
    if (classes >= 2 && pw.length >= minLen) score += 1;
    if (classes >= 3 && pw.length >= Math.max(minLen, 14)) score += 1;

    var labels = ['Empty', 'Weak', 'Fair', 'Good', 'Strong'];
    var colors = ['#94a3b8', '#ef4444', '#f59e0b', '#3b82f6', '#22c55e'];
    return {
      score: score,
      label: labels[score],
      color: colors[score],
      pct: (score / 4) * 100,
      lenOk: lenOk,
      varietyOk: classes >= 2,
    };
  }

  function attachRegistrationChecklist(pwInput, minLen) {
    var box = document.createElement('div');
    box.className = 'dc-strength';
    box.innerHTML =
      '<div class="dc-strength-header"><span>Password strength</span><strong class="dc-strength-label">Enter a password</strong></div>' +
      '<div class="dc-strength-bar"><div class="dc-strength-fill"></div></div>' +
      '<ul class="dc-checklist">' +
      '  <li class="dc-check-item" data-rule="len">○ At least ' + minLen + ' characters</li>' +
      '  <li class="dc-check-item" data-rule="variety">○ Mix of letters, numbers, or symbols recommended</li>' +
      '</ul>' +
      '<p class="dc-strength-note">Strength indicator helps avoid common passwords; it is not a guarantee of account security.</p>';
    var anchor = pwInput.closest('.pf-v5-c-input-group') || pwInput;
    anchor.insertAdjacentElement('afterend', box);

    var labelEl = box.querySelector('.dc-strength-label');
    var fillEl = box.querySelector('.dc-strength-fill');
    var lenEl = box.querySelector('[data-rule="len"]');
    var varEl = box.querySelector('[data-rule="variety"]');

    function update() {
      var val = pwInput.value || '';
      if (!val) {
        labelEl.textContent = 'Enter a password';
        fillEl.style.width = '0%';
        lenEl.classList.remove('is-met');
        lenEl.textContent = '○ At least ' + minLen + ' characters';
        varEl.classList.remove('is-met');
        varEl.textContent = '○ Mix of letters, numbers, or symbols recommended';
        return;
      }
      var res = scorePassword(val, minLen);
      labelEl.textContent = res.label;
      labelEl.style.color = res.color;
      fillEl.style.width = res.pct + '%';
      fillEl.style.backgroundColor = res.color;

      lenEl.classList.toggle('is-met', res.lenOk);
      lenEl.textContent = (res.lenOk ? '✓ ' : '○ ') + 'At least ' + minLen + ' characters';

      varEl.classList.toggle('is-met', res.varietyOk);
      varEl.textContent = (res.varietyOk ? '✓ ' : '○ ') + 'Mix of letters, numbers, or symbols recommended';
    }

    pwInput.addEventListener('input', update);
  }

  function addRecoveryNoticeIfNeeded() {
    var resetAllowed = document.body.getAttribute('data-reset-allowed') === 'true';
    var pageId = document.body.getAttribute('data-page-id') || '';
    if (!resetAllowed && pageId === 'login') {
      var card = document.querySelector('.dc-card');
      if (card && !card.querySelector('.dc-info-box')) {
        var info = document.createElement('div');
        info.className = 'dc-info-box';
        info.textContent =
          'Self-service password reset and email verification are not enabled in this local environment. Contact your administrator if you need account recovery.';
        card.appendChild(info);
      }
    }
  }

  function setupLoginForm(form) {
    form.setAttribute('novalidate', 'novalidate');
    var userInput = form.querySelector('#username, input[name="username"]');
    var pwInput = form.querySelector('#password, input[name="password"]');
    var submitBtn = form.querySelector('#kc-login, button[type="submit"], input[type="submit"]');
    var submitting = false;

    if (userInput) {
      userInput.setAttribute('maxlength', '254');
      userInput.setAttribute('autocomplete', 'username');
    }
    if (pwInput) {
      pwInput.setAttribute('maxlength', '128');
      pwInput.setAttribute('autocomplete', 'current-password');
      enhancePasswordVisibility(pwInput);
      attachCapsLockWarning(pwInput);
    }

    function validateUsername() {
      if (!userInput) return true;
      var trimmed = userInput.value.trim();
      userInput.value = trimmed;
      if (!trimmed) {
        return setFieldError(userInput, 'Please enter your username or email address.');
      }
      if (trimmed.indexOf('@') !== -1 && !EMAIL_RE.test(trimmed)) {
        return setFieldError(userInput, 'Please enter a valid email address.');
      }
      if (trimmed.length > 254) {
        return setFieldError(userInput, 'Username or email must be 254 characters or fewer.');
      }
      return setFieldError(userInput, '');
    }

    function validatePassword() {
      if (!pwInput) return true;
      // Never trim passwords or enforce registration complexity rules on login
      if (!pwInput.value) {
        return setFieldError(pwInput, 'Please enter your password.');
      }
      return setFieldError(pwInput, '');
    }

      if (submitBtn) submitBtn.disabled = false;
      if (userInput) {
        userInput.addEventListener('blur', validateUsername);
        userInput.addEventListener('input', function () {
          if (submitBtn && !submitting) submitBtn.disabled = false;
          if (userInput.classList.contains('dc-input-invalid')) validateUsername();
          showFormAlert(form, '');
        });
      }
    if (pwInput) {
      pwInput.addEventListener('blur', validatePassword);
      pwInput.addEventListener('input', function () {
        if (submitBtn && !submitting) submitBtn.disabled = false;
        if (pwInput.classList.contains('dc-input-invalid')) validatePassword();
        showFormAlert(form, '');
      });
    }

    form.addEventListener('submit', function (e) {
      if (submitting) {
        e.preventDefault();
        return;
      }
      var okUser = validateUsername();
      var okPw = validatePassword();
      if (!okUser || !okPw) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (submitBtn) submitBtn.disabled = false;
        showFormAlert(form, 'Please fix the highlighted fields before signing in.');
        var firstBad = form.querySelector('.dc-input-invalid');
        if (firstBad && typeof firstBad.focus === 'function') firstBad.focus();
        return;
      }
      submitting = true;
      if (submitBtn) {
        submitBtn.classList.add('dc-btn-loading');
        submitBtn.setAttribute('aria-disabled', 'true');
        if (submitBtn.tagName === 'BUTTON') submitBtn.textContent = 'Signing in...';
        else submitBtn.value = 'Signing in...';
      }
    });
  }

  function setupRegisterForm(form, minLen) {
    form.setAttribute('novalidate', 'novalidate');
    var firstName = form.querySelector('#firstName, input[name="firstName"]');
    var lastName = form.querySelector('#lastName, input[name="lastName"]');
    var email = form.querySelector('#email, input[name="email"]');
    var username = form.querySelector('#username, input[name="username"]');
    var pw = form.querySelector('#password, input[name="password"]');
    var pwConfirm = form.querySelector('#password-confirm, input[name="password-confirm"]');
    var submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
    var submitting = false;

    if (pw) {
      pw.setAttribute('autocomplete', 'new-password');
      pw.setAttribute('maxlength', '128');
      enhancePasswordVisibility(pw);
      attachCapsLockWarning(pw);
      attachRegistrationChecklist(pw, minLen);
    }
    if (pwConfirm) {
      pwConfirm.setAttribute('autocomplete', 'new-password');
      pwConfirm.setAttribute('maxlength', '128');
      enhancePasswordVisibility(pwConfirm);
    }

    function validateName(input, label) {
      if (!input) return true;
      var trimmed = input.value.trim();
      input.value = trimmed;
      if (!trimmed) return setFieldError(input, label + ' is required.');
      if (!NAME_RE.test(trimmed)) {
        return setFieldError(input, label + ' may only contain letters, spaces, hyphens, apostrophes, or periods.');
      }
      return setFieldError(input, '');
    }

    function validateEmail() {
      if (!email) return true;
      var trimmed = email.value.trim();
      email.value = trimmed;
      if (!trimmed) return setFieldError(email, 'Email address is required.');
      if (trimmed.length > 254 || !EMAIL_RE.test(trimmed)) {
        return setFieldError(email, 'Please enter a valid email address.');
      }
      return setFieldError(email, '');
    }

    function validateUsername() {
      if (!username) return true;
      var trimmed = username.value.trim();
      username.value = trimmed;
      if (!trimmed) return setFieldError(username, 'Username is required.');
      if (!USERNAME_RE.test(trimmed)) {
        return setFieldError(username, 'Username must be 3–64 characters (letters, numbers, ., _, -, or @).');
      }
      return setFieldError(username, '');
    }

    function validatePw() {
      if (!pw) return true;
      var val = pw.value || '';
      if (!val) return setFieldError(pw, 'Password is required.');
      if (val.length < minLen) {
        return setFieldError(pw, 'Password must be at least ' + minLen + ' characters.');
      }
      if (val.length > 128) {
        return setFieldError(pw, 'Password must be 128 characters or fewer.');
      }
      return setFieldError(pw, '');
    }

    function validateConfirm() {
      if (!pwConfirm || !pw) return true;
      if (!pwConfirm.value) return setFieldError(pwConfirm, 'Please confirm your password.');
      if (pwConfirm.value !== pw.value) {
        return setFieldError(pwConfirm, 'Passwords do not match.');
      }
      return setFieldError(pwConfirm, '');
    }

    [
      [firstName, function () { return validateName(firstName, 'First name'); }],
      [lastName, function () { return validateName(lastName, 'Last name'); }],
      [email, validateEmail],
      [username, validateUsername],
      [pw, validatePw],
      [pwConfirm, validateConfirm],
    ].forEach(function (pair) {
      var input = pair[0];
      var fn = pair[1];
      if (!input) return;
      input.addEventListener('blur', fn);
      input.addEventListener('input', function () {
        if (input.classList.contains('dc-input-invalid')) fn();
        if (input === pw && pwConfirm && pwConfirm.value) validateConfirm();
        showFormAlert(form, '');
      });
    });

    form.addEventListener('submit', function (e) {
      if (submitting) {
        e.preventDefault();
        return;
      }
      var checks = [
        validateName(firstName, 'First name'),
        validateName(lastName, 'Last name'),
        validateEmail(),
        validateUsername(),
        validatePw(),
        validateConfirm(),
      ];
      if (checks.some(function (ok) { return !ok; })) {
        e.preventDefault();
        showFormAlert(form, 'Please correct the highlighted fields before creating your account.');
        var firstBad = form.querySelector('.dc-input-invalid');
        if (firstBad && typeof firstBad.focus === 'function') firstBad.focus();
        return;
      }
      submitting = true;
      if (submitBtn) {
        submitBtn.classList.add('dc-btn-loading');
        submitBtn.setAttribute('aria-disabled', 'true');
        if (submitBtn.tagName === 'BUTTON') submitBtn.textContent = 'Creating account...';
        else submitBtn.value = 'Creating account...';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var minLen = parseMinLength();
    addRecoveryNoticeIfNeeded();

    var loginForm = document.getElementById('kc-form-login');
    if (loginForm) setupLoginForm(loginForm);

    var registerForm = document.getElementById('kc-register-form');
    if (registerForm) setupRegisterForm(registerForm, minLen);
  });
})();
