<#macro registrationLayout bodyClass="" displayInfo=false displayMessage=true displayRequiredFields=false>
<#assign attrs = (realm.attributes)!{} />
<#assign dcAppName = (attrs['dc_app_name']!'')?has_content?then(attrs['dc_app_name'], realm.displayName!'Developer Cloud') />
<#assign dcLogoUrl = attrs['dc_logo_url']!'' />
<#assign dcFaviconUrl = attrs['dc_favicon_url']!'' />
<#assign dcPrimary = attrs['dc_primary_color']!'#059669' />
<#assign dcBg = attrs['dc_bg_color']!'#0B1513' />
<#assign dcCard = attrs['dc_card_bg_color']!'#10211E' />
<#assign dcText = attrs['dc_text_color']!'#EAF3F0' />
<#assign dcRadius = attrs['dc_button_radius']!'8px' />
<#assign dcMode = attrs['dc_appearance_mode']!'dark' />
<#assign dcLayout = attrs['dc_layout']!'centered' />
<#assign dcLoginTitle = attrs['dc_login_title']!'' />
<#assign dcLoginDesc = attrs['dc_login_description']!'' />
<#assign dcRegTitle = attrs['dc_register_title']!'' />
<#assign dcRegDesc = attrs['dc_register_description']!'' />
<#assign dcFooter = attrs['dc_footer_text']!'' />
<#assign dcPrivacy = attrs['dc_privacy_url']!'' />
<#assign dcTerms = attrs['dc_terms_url']!'' />
<#assign isRegisterPage = (pageId!'') == 'login-register' || (pageId!'') == 'register' />
<!DOCTYPE html>
<html lang="${(locale.currentLanguageTag)!'en'}" class="dc-mode-${dcMode}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title><#nested "title"> — ${dcAppName}</title>
  <#if dcFaviconUrl?has_content>
    <link rel="icon" href="${dcFaviconUrl}">
  </#if>
  <#if properties.styles?has_content>
    <#list properties.styles?split(' ') as style>
      <link href="${url.resourcesPath}/${style}" rel="stylesheet" />
    </#list>
  </#if>
  <#if properties.scripts?has_content>
    <#list properties.scripts?split(' ') as script>
      <script src="${url.resourcesPath}/${script}" defer></script>
    </#list>
  </#if>
  <style>
    :root {
      --dc-primary: ${dcPrimary};
      --dc-bg: ${dcBg};
      --dc-card: ${dcCard};
      --dc-text: ${dcText};
      --dc-radius: ${dcRadius};
    }
  </style>
</head>
<body class="dc-body dc-layout-${dcLayout} dc-mode-${dcMode}" data-page-id="${pageId!''}" data-app-name="${dcAppName}" data-pw-policy="${(realm.passwordPolicy?string)!''}" data-reset-allowed="${(realm.resetPasswordAllowed?c)!'false'}" data-login-email="${(realm.loginWithEmailAllowed?c)!'true'}">
  <div class="dc-shell">
    <main class="dc-main">
      <#if dcLayout == 'split'>
        <aside class="dc-split-aside" aria-label="Application overview">
          <div class="dc-brand">
            <#if dcLogoUrl?has_content>
              <img src="${dcLogoUrl}" alt="${dcAppName} logo" class="dc-brand-logo" />
            <#else>
              <span class="dc-brand-badge">${dcAppName?substring(0, 1)?upper_case}</span>
            </#if>
            <span class="dc-brand-name">${dcAppName}</span>
          </div>
          <h2 class="dc-title">${isRegisterPage?then(dcRegTitle?has_content?then(dcRegTitle, 'Create your account'), dcLoginTitle?has_content?then(dcLoginTitle, 'Welcome back'))}</h2>
          <p class="dc-subtitle">${isRegisterPage?then(dcRegDesc, dcLoginDesc)}</p>
        </aside>
      </#if>

      <section class="dc-card" aria-labelledby="dc-heading">
        <div class="dc-brand">
          <#if dcLogoUrl?has_content>
            <img src="${dcLogoUrl}" alt="${dcAppName} logo" class="dc-brand-logo" />
          <#else>
            <span class="dc-brand-badge">${dcAppName?substring(0, 1)?upper_case}</span>
          </#if>
          <span class="dc-brand-name">${dcAppName}</span>
        </div>

        <h1 id="dc-heading" class="dc-title">
          <#if isRegisterPage && dcRegTitle?has_content>
            ${dcRegTitle}
          <#elseif (pageId!'') == 'login' && dcLoginTitle?has_content>
            ${dcLoginTitle}
          <#else>
            <#nested "header">
          </#if>
        </h1>

        <#if isRegisterPage && dcRegDesc?has_content>
          <p class="dc-subtitle">${dcRegDesc}</p>
        <#elseif (pageId!'') == 'login' && dcLoginDesc?has_content>
          <p class="dc-subtitle">${dcLoginDesc}</p>
        </#if>

        <#if displayMessage && message?has_content && (message.type != 'warning' || !isAppInitiatedAction??)>
          <div class="dc-alert dc-alert-${message.type}" role="alert">
            <span>${kcSanitize(message.summary)?no_esc}</span>
          </div>
        </#if>

        <#nested "form">

        <#if displayInfo>
          <div style="margin-top: 16px;">
            <#nested "info">
          </div>
        </#if>

        <#if realm.password && social?? && social.providers?has_content>
          <div style="margin-top: 18px; border-top: 1px solid var(--dc-border); padding-top: 14px;">
            <#nested "socialProviders">
          </div>
        </#if>
      </section>
    </main>

    <#if dcFooter?has_content || dcPrivacy?has_content || dcTerms?has_content>
      <footer class="dc-footer">
        <#if dcFooter?has_content><span>${dcFooter}</span></#if>
        <#if dcPrivacy?has_content><a href="${dcPrivacy}" target="_blank" rel="noopener noreferrer">Privacy Policy</a></#if>
        <#if dcTerms?has_content><a href="${dcTerms}" target="_blank" rel="noopener noreferrer">Terms of Service</a></#if>
      </footer>
    </#if>
  </div>
</body>
</html>
</#macro>
