<#ftl output_format="HTML">
<#import "template.ftl" as layout>
<@layout.emailLayout>
<#assign dcPrimary = (realm.attributes["dcEmailPrimaryColor"])!"#2563EB">
<#assign dcHeading = (realm.attributes["dcEmailVerifyHeading"])!"Verify your email address">
<#assign dcBody = (realm.attributes["dcEmailVerifyBody"])!"Please confirm your email address to activate your account.">
<#assign dcButton = (realm.attributes["dcEmailVerifyButton"])!"Verify Email">
<h2 style="margin:0 0 12px 0;font-size:20px;font-weight:600;">${dcHeading}</h2>
<p style="margin:0 0 20px 0;">${dcBody}</p>
<p style="margin:0 0 24px 0;">
  <a href="${link}" style="display:inline-block;padding:12px 22px;background-color:${dcPrimary};color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">${dcButton}</a>
</p>
<p style="margin:0;font-size:12px;opacity:0.75;">
  This link will expire in ${linkExpirationFormatter(linkExpiration)}. If you did not request this, you can safely ignore this email.
</p>
</@layout.emailLayout>
