<#ftl output_format="HTML">
<#macro emailLayout>
<#assign dcAppName = (realm.attributes["dcEmailAppName"])!(realm.displayName)!"Developer Cloud Auth">
<#assign dcPrimary = (realm.attributes["dcEmailPrimaryColor"])!"#2563EB">
<#assign dcBg = (realm.attributes["dcEmailBgColor"])!"#0F172A">
<#assign dcCard = (realm.attributes["dcEmailCardColor"])!"#1E293B">
<#assign dcText = (realm.attributes["dcEmailTextColor"])!"#F8FAFC">
<#assign dcFooter = (realm.attributes["dcEmailFooterText"])!("Sent securely by " + dcAppName)>
<#assign dcLogo = (realm.attributes["dcEmailLogoUrl"])!"">
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${dcAppName}</title>
</head>
<body style="margin:0;padding:24px;background-color:${dcBg};color:${dcText};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:${dcCard};border-radius:12px;border:1px solid rgba(148,163,184,0.2);overflow:hidden;">
    <tr>
      <td style="padding:28px 28px 16px 28px;border-bottom:1px solid rgba(148,163,184,0.15);">
        <#if dcLogo?has_content>
          <img src="${dcLogo}" alt="${dcAppName}" style="max-height:36px;margin-bottom:10px;display:block;" />
        </#if>
        <div style="font-size:18px;font-weight:700;color:${dcText};">${dcAppName}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px 28px;font-size:15px;line-height:1.6;color:${dcText};">
        <#nested>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 28px;border-top:1px solid rgba(148,163,184,0.15);font-size:12px;color:rgba(248,250,252,0.7);">
        ${dcFooter}
      </td>
    </tr>
  </table>
</body>
</html>
</#macro>
