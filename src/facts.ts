// docs/spec/facts.md에 정의된 Fact 키. 여기 없는 키는 만들지도, 지식 베이스에서 참조하지도 않는다.
// facts.test.ts가 facts.md와 같은지 확인한다.
export const FACT_KEYS = new Set([
  // 1. 프로젝트
  "scan_mode", "region", "framework", "apps", "dependencies",
  "uses_supabase", "uses_firebase", "uses_openai", "uses_anthropic", "uses_vercel",
  "overseas_services", "payment_sdks", "unsupported_platforms", "dependency_audit", "dependency_groups",
  // 2. 페이지
  "pages", "footer_links", "footer_text",
  // 3. 개인정보
  "personal_forms", "uncertain_personal_forms", "collects_personal_info", "auth_signals", "analytics_scripts", "external_embeds",
  // 4. 콘텐츠·UX
  "visible_text", "all_text", "buttons", "review_components", "hardcoded_reviews", "user_content",
  // 5. 접근성
  "img_missing_alt",
  // 6. 보안
  "git_tracked", "gitignored", "env_files", "env_files_exposed", "session_files_exposed", "secrets_exposed", "secrets_suspected", "secrets_ignored", "public_keys_needing_restriction",
  "supabase_migrations", "supabase_tables_without_rls", "supabase_open_policies", "supabase_from_calls", "service_role_in_client", "firebase_open_rules", "dangerous_patterns",
  "firebase_rules_files", "authz_login_only", "firebase_owner_field_unchecked", "public_storage_buckets", "storage_calls", "storage_configs", "privileged_sql", "admin_api_routes", "id_routes",
  // 7. 렌더링
  "axe_violations", "contrast_failures", "keyboard_forms", "cookies_before_consent", "live_check_errors", "live_session",
]);
