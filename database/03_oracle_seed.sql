-- Development fixtures only. For production, load site configuration and provision an owner separately.
-- ============================================================================
-- Ragnos GymOS — Step 3: Initial Seed Data for Oracle AI Database 26ai Free
-- Run as: ragnos_app@localhost:1521/FREEPDB1 (after 02_oracle_schema.sql)
-- ============================================================================

-- 1. Gym Settings
INSERT INTO gym_settings (
  id, gym_name_en, gym_name_ar, tagline_en, tagline_ar, logo_url, logo_backdrop,
  address_en, address_ar, phone, email, website, instagram, operating_hours_en,
  operating_hours_ar, cr_number, terms_en, terms_ar, signature_name, stamp_label,
  show_stamp, receipt_footer_en, receipt_footer_ar, receipt_prefix, primary_color,
  accent_color, default_receipt_format, tax_rate_percent, rounding_decimals,
  max_discount_percent, ramadan_mode_enabled, ramadan_hours_en, ramadan_hours_ar
) VALUES (
  'default',
  'Stretch Fitness Center',
  'سترتش فتنس سنتر',
  'Gym Open 24 Hours · Swimming Pool 5:00 AM – 2:00 AM',
  'النادي مفتوح ٢٤ ساعة · المسبح ٥:٠٠ صباحاً – ٢:٠٠ صباحاً',
  '/assets/aistudio/ragnos-gymos-logo_3d4be7da.png',
  'dark',
  'Aknan (Wafra) Complex, Block-3, Salmiya, Kuwait',
  'مجمع أكنان (الوفرة)، قطعة ٣، السالمية، الكويت',
  '+965 6555 6134',
  'info@stretchfitness.kw',
  'https://stretchfitness.kw',
  '@stretch_fc',
  'Gym 24 Hours · Pool 5:00 AM – 2:00 AM',
  'النادي ٢٤ ساعة · المسبح ٥:٠٠ ص – ٢:٠٠ ص',
  'CR-KW-2026-84192',
  'Memberships & academy classes are non-refundable and non-transferable. Missed PT, swimming, or kids fitness sessions cannot be replaced. Locker deposits are refunded upon key return.',
  'الاشتراكات وحصص الأكاديمية غير قابلة للاسترجاع أو التحويل. الحصص الفائتة في التدريب الشخصي أو السباحة أو اللياقة للأطفال لا تعوض. يتم استرداد تأمين الخزانة عند تسليم المفتاح.',
  'Noura Al-Subaie · Club Director',
  'STRETCH FITNESS CENTER · KUWAIT',
  1,
  'Thank you for training at Stretch Fitness Center · WhatsApp: +965 6555 6134',
  'شكراً لتدريبك في سترتش فتنس سنتر · واتساب: 65556134 965+',
  'RGN-2026',
  '#00D9F5',
  '#FF6B2C',
  'A4',
  0,
  3,
  15,
  1,
  'Ramadan Hours: Gym 24 Hours · Pool 05:00 AM – 02:00 AM',
  'ساعات العمل في رمضان: النادي ٢٤ ساعة · المسبح ٠٥:٠٠ ص – ٠٢:٠٠ ص'
);

-- 2. Role Permissions
INSERT INTO role_permissions (role, sections_json, can_view_revenue, can_view_unmasked_civil_id, can_view_financial_notifs, can_view_stock_alerts)
VALUES ('master_key', '{"dashboard":true,"members":true,"plans":true,"billing":true,"attendance":true,"personal_training":true,"lockers":true,"academy":true,"visitors":true,"trainers":true,"inventory":true,"reports":true,"settings":true,"support":true}', 1, 1, 1, 1);

INSERT INTO role_permissions (role, sections_json, can_view_revenue, can_view_unmasked_civil_id, can_view_financial_notifs, can_view_stock_alerts)
VALUES ('admin', '{"dashboard":true,"members":true,"plans":true,"billing":true,"attendance":true,"personal_training":true,"lockers":true,"academy":true,"visitors":true,"trainers":true,"inventory":true,"reports":true,"settings":true,"support":true}', 1, 1, 1, 1);

INSERT INTO role_permissions (role, sections_json, can_view_revenue, can_view_unmasked_civil_id, can_view_financial_notifs, can_view_stock_alerts)
VALUES ('manager', '{"dashboard":true,"members":true,"plans":true,"billing":true,"attendance":true,"personal_training":true,"lockers":true,"academy":true,"visitors":true,"trainers":true,"inventory":true,"reports":true,"settings":false,"support":true}', 1, 0, 1, 1);

INSERT INTO role_permissions (role, sections_json, can_view_revenue, can_view_unmasked_civil_id, can_view_financial_notifs, can_view_stock_alerts)
VALUES ('reception', '{"dashboard":true,"members":true,"plans":true,"billing":true,"attendance":true,"personal_training":true,"lockers":true,"academy":true,"visitors":true,"trainers":false,"inventory":true,"reports":false,"settings":false,"support":true}', 0, 0, 0, 1);

INSERT INTO role_permissions (role, sections_json, can_view_revenue, can_view_unmasked_civil_id, can_view_financial_notifs, can_view_stock_alerts)
VALUES ('trainer', '{"dashboard":true,"members":true,"plans":false,"billing":false,"attendance":true,"personal_training":true,"lockers":false,"academy":true,"visitors":false,"trainers":true,"inventory":false,"reports":false,"settings":false,"support":true}', 0, 0, 0, 0);

-- 3. System Users (PBKDF2-SHA256 600,000 iterations)
INSERT INTO system_users (id, username, full_name_en, full_name_ar, phone, password_hash, password_salt, iterations, role, is_active, last_login)
VALUES ('usr-master', 'owner@ragnos.kw', 'Sheikh Faisal Al-Sabah', 'الشيخ فيصل الصباح', '+965 9900 1000', 'GcTXWYm4dsyJ0z0tu26XAYci0NzW6uHBnLgayaKAk8U=', 'nzgWHvc98kKOipaqfCu2Uw==', 600000, 'master_key', 1, '2026-11-17 09:00');

INSERT INTO system_users (id, username, full_name_en, full_name_ar, phone, password_hash, password_salt, iterations, role, is_active, last_login)
VALUES ('usr-1', 'admin@ragnos.kw', 'Khalid Al-Mutawa', 'خالد المطوع', '+965 9900 2000', 'stNs2In1xtJha6iJ+x0ZGcaWa03eTdakeXPbhWDXu4g=', 'EnCvN2c9HXYoNGD7837iVw==', 600000, 'admin', 1, '2026-11-17 08:30');

INSERT INTO system_users (id, username, full_name_en, full_name_ar, phone, password_hash, password_salt, iterations, role, is_active, last_login)
VALUES ('usr-manager', 'manager@ragnos.kw', 'Noura Al-Subaie', 'نورة السبيعي', '+965 9940 1120', 'kzy34kQ2LS6Bof+c9toM4PoPchtl/PNkeS/UiOjTyOQ=', 'WNiVOZgUPSEI/+abvt98AQ==', 600000, 'manager', 1, '2026-11-17 08:02');

INSERT INTO system_users (id, username, full_name_en, full_name_ar, phone, password_hash, password_salt, iterations, role, is_active, last_login)
VALUES ('usr-2', 'reception@ragnos.kw', 'Jasem Al-Kandari', 'جاسم الكندري', '+965 6555 6134', 'DYwG435arRTiCqBeuECK/5l3550285g0KmefawtXFxk=', 'JBPxpkxwLYFo3XY2mmhQOQ==', 600000, 'reception', 1, '2026-11-17 07:05');

INSERT INTO system_users (id, username, full_name_en, full_name_ar, phone, password_hash, password_salt, iterations, role, is_active, last_login)
VALUES ('usr-3', 'trainer@ragnos.kw', 'Bader Al-Ajmi', 'بدر العجمي', '+965 5521 8830', '1EOHsFvU+9ARStd6efgsdPxfGYyRT0rnno6ixTrz/OM=', 'XOwKzj2WLLC2PeCq86Xe3Q==', 600000, 'trainer', 1, '2026-11-16 14:15');

-- 4. Membership Plans
INSERT INTO membership_plans (id, name_en, name_ar, duration_days, bonus_days, offer_category, badge_en, badge_ar, price_kwd, freeze_days_allowed, features_en_json, features_ar_json, gender_eligibility, is_active, is_vip)
VALUES ('plan-spec-1m-1w', '1 Month + 1 Week Free', 'شهر + أسبوع مجاني', 37, 7, 'special_offer', 'Special Offer', 'عرض خاص', 40.000, 5, '["Gym Open 24 Hours Access","Pool Facility (5:00 AM – 2:00 AM)","+1 Week Free Included (37 Days Total)"]', '["دخول النادي ٢٤ ساعة","المسبح (٥:٠٠ ص – ٢:٠٠ ص)","يشمل أسبوع مجاني (٣٧ يوم إجمالاً)"]', 'both', 1, 0);

INSERT INTO membership_plans (id, name_en, name_ar, duration_days, bonus_days, offer_category, badge_en, badge_ar, price_kwd, freeze_days_allowed, features_en_json, features_ar_json, gender_eligibility, is_active, is_vip)
VALUES ('plan-spec-2m-1m', '2 Months + 1 Month Free', 'شهران + شهر مجاني', 90, 30, 'special_offer', 'Special Offer', 'عرض خاص', 60.000, 10, '["Gym Open 24 Hours Access","Pool Facility (5:00 AM – 2:00 AM)","+1 Month Free Included (90 Days Total)"]', '["دخول النادي ٢٤ ساعة","المسبح (٥:٠٠ ص – ٢:٠٠ ص)","يشمل شهر مجاني (٩٠ يوم إجمالاً)"]', 'both', 1, 0);

INSERT INTO membership_plans (id, name_en, name_ar, duration_days, bonus_days, offer_category, badge_en, badge_ar, price_kwd, freeze_days_allowed, features_en_json, features_ar_json, gender_eligibility, is_active, is_vip)
VALUES ('plan-spec-3m-3m', '3 Months + 3 Months Free', '٣ أشهر + ٣ أشهر مجانية', 180, 90, 'special_offer', 'Special Offer', 'عرض خاص', 95.000, 21, '["Gym Open 24 Hours Access","Pool Facility (5:00 AM – 2:00 AM)","+3 Months Free Included (180 Days Total)"]', '["دخول النادي ٢٤ ساعة","المسبح (٥:٠٠ ص – ٢:٠٠ ص)","يشمل ٣ أشهر مجانية (١٨٠ يوم إجمالاً)"]', 'both', 1, 0);

INSERT INTO membership_plans (id, name_en, name_ar, duration_days, bonus_days, offer_category, badge_en, badge_ar, price_kwd, freeze_days_allowed, features_en_json, features_ar_json, gender_eligibility, is_active, is_vip)
VALUES ('plan-spec-6m-45d', '6 Months + 45 Days Free', '٦ أشهر + ٤٥ يوم مجاني', 225, 45, 'special_offer', 'Special Offer', 'عرض خاص', 140.000, 30, '["Gym Open 24 Hours Access","Pool Facility (5:00 AM – 2:00 AM)","+45 Days Free Included (225 Days Total)"]', '["دخول النادي ٢٤ ساعة","المسبح (٥:٠٠ ص – ٢:٠٠ ص)","يشمل ٤٥ يوم مجاني (٢٢٥ يوم إجمالاً)"]', 'both', 1, 0);

INSERT INTO membership_plans (id, name_en, name_ar, duration_days, bonus_days, offer_category, badge_en, badge_ar, price_kwd, freeze_days_allowed, features_en_json, features_ar_json, gender_eligibility, is_active, is_vip)
VALUES ('plan-spec-1y-6m', '1 Year + 6 Months Free', 'سنة + ٦ أشهر مجانية', 545, 180, 'special_offer', 'Special Offer · VIP', 'عرض خاص · VIP', 179.000, 60, '["18 Months Total Access (1 Year + 6 Months Free)","Gym Open 24 Hours + Pool (5:00 AM – 2:00 AM)","Modern Equipment & Expert Support"]', '["١٨ شهراً إجمالاً (سنة + ٦ أشهر مجانية)","نادي ٢٤ ساعة + مسبح (٥:٠٠ ص – ٢:٠٠ ص)","أجهزة حديثة ودعم تدريبي متكامل"]', 'both', 1, 1);

INSERT INTO membership_plans (id, name_en, name_ar, duration_days, bonus_days, offer_category, badge_en, badge_ar, price_kwd, freeze_days_allowed, features_en_json, features_ar_json, gender_eligibility, is_active, is_vip)
VALUES ('plan-male-1m-1m', '1 Month + 1 Month Free (Male)', 'شهر + شهر مجاني (رجال)', 60, 30, 'male_offer', 'Exclusive Male Offer', 'عرض الرجال الحصري', 50.000, 7, '["Gym 24 Hours & Pool 5:00 AM – 2:00 AM","+1 Month Free (60 Days Total)","Modern Equipment & Positive Community"]', '["نادي ٢٤ ساعة ومسبح ٥:٠٠ ص – ٢:٠٠ ص","يشمل شهر مجاني (٦٠ يوم إجمالاً)","أجهزة حديثة ودعم احترافي"]', 'men', 1, 0);

INSERT INTO membership_plans (id, name_en, name_ar, duration_days, bonus_days, offer_category, badge_en, badge_ar, price_kwd, freeze_days_allowed, features_en_json, features_ar_json, gender_eligibility, is_active, is_vip)
VALUES ('plan-male-2m-1m', '2 Months + 1 Month Free (Male)', 'شهران + شهر مجاني (رجال)', 90, 30, 'male_offer', 'Exclusive Male Offer', 'عرض الرجال الحصري', 60.000, 14, '["Gym 24 Hours & Pool 5:00 AM – 2:00 AM","+1 Month Free (90 Days Total)","Modern Equipment & Pool Facility"]', '["نادي ٢٤ ساعة ومسبح ٥:٠٠ ص – ٢:٠٠ ص","يشمل شهر مجاني (٩٠ يوم إجمالاً)","أجهزة حديثة ومرافق المسبح"]', 'men', 1, 0);

INSERT INTO membership_plans (id, name_en, name_ar, duration_days, bonus_days, offer_category, badge_en, badge_ar, price_kwd, freeze_days_allowed, features_en_json, features_ar_json, gender_eligibility, is_active, is_vip)
VALUES ('plan-male-3m-1m', '3 Months + 1 Month Free (Male)', '٣ أشهر + شهر مجاني (رجال)', 120, 30, 'male_offer', 'Exclusive Male Offer', 'عرض الرجال الحصري', 70.000, 15, '["Gym 24 Hours & Pool 5:00 AM – 2:00 AM","+1 Month Free (120 Days Total)","Better Health & Expert Support"]', '["نادي ٢٤ ساعة ومسبح ٥:٠٠ ص – ٢:٠٠ ص","يشمل شهر مجاني (١٢٠ يوم إجمالاً)","رعاية صحية ودعم فني مستمر"]', 'men', 1, 0);

INSERT INTO membership_plans (id, name_en, name_ar, duration_days, bonus_days, offer_category, badge_en, badge_ar, price_kwd, freeze_days_allowed, features_en_json, features_ar_json, gender_eligibility, is_active, is_vip)
VALUES ('plan-male-6m-1m', '6 Months + 1 Month Free (Male)', '٦ أشهر + شهر مجاني (رجال)', 210, 30, 'male_offer', 'Exclusive Male Offer', 'عرض الرجال الحصري', 95.000, 30, '["Gym 24 Hours & Pool 5:00 AM – 2:00 AM","+1 Month Free (210 Days Total)","All Gym & Pool Facilities Included"]', '["نادي ٢٤ ساعة ومسبح ٥:٠٠ ص – ٢:٠٠ ص","يشمل شهر مجاني (٢١٠ يوم إجمالاً)","دخول كامل لجميع مرافق النادي والمسبح"]', 'men', 1, 0);

-- 5. Staff Members
INSERT INTO staff_members (id, staff_code, full_name_en, full_name_ar, role, specialty_en, specialty_ar, phone, email, civil_id, dob, hire_date, nationality, address, emergency_contact, salary_kwd, shift_type, shift_en, shift_ar, prayer_break_time, meal_break_time, gender_assignment, status, photo_url)
VALUES ('staff-1', 'STF-101', 'Noura Al-Subaie', 'نورة السبيعي', 'Manager', 'Club Operations & Member Experience', 'إدارة العمليات وتجربة الأعضاء', '+965 9940 1120', 'noura@ragnos.kw', '289061200411', '1989-06-12', '2024-02-01', 'Kuwaiti', 'Fahaheel, Block 10, St 4', '+965 9940 0001', 1150.000, 'day', '08:00 – 16:00', '٠٨:٠٠ – ١٦:٠٠', '11:45 – 12:05 (Dhuhr)', '13:00 – 13:45 (Lunch)', 'both', 'active', '/src/assets/images/director_operations_female_1794980176332.jpg');

INSERT INTO staff_members (id, staff_code, full_name_en, full_name_ar, role, specialty_en, specialty_ar, phone, email, civil_id, dob, hire_date, nationality, address, emergency_contact, salary_kwd, shift_type, shift_en, shift_ar, prayer_break_time, meal_break_time, gender_assignment, status, photo_url)
VALUES ('staff-2', 'STF-102', 'Bader Al-Ajmi', 'بدر العجمي', 'Senior Coach', 'Powerlifting & Strength Conditioning', 'رفع الأثقال والقوة البدنية', '+965 5521 8830', 'bader@ragnos.kw', '291041800722', '1991-04-18', '2024-05-15', 'Kuwaiti', 'Mangaf, Block 4, St 18', '+965 5521 0010', 780.000, 'night', '15:00 – 23:00', '١٥:٠٠ – ٢٣:٠٠', '17:05 – 17:25 (Maghrib) & 18:25 – 18:45 (Isha)', '20:00 – 20:45 (Dinner)', 'men', 'active', '/src/assets/images/coach_strength_male_1794980174721.jpg');

INSERT INTO staff_members (id, staff_code, full_name_en, full_name_ar, role, specialty_en, specialty_ar, phone, email, civil_id, dob, hire_date, nationality, address, emergency_contact, salary_kwd, shift_type, shift_en, shift_ar, prayer_break_time, meal_break_time, gender_assignment, status, photo_url)
VALUES ('staff-3', 'STF-103', 'Hessa Al-Qabandi', 'حصة القبندي', 'Trainer', 'Functional Mobility & HIIT', 'اللياقة الوظيفية والتمارين عالية الشدة', '+965 6618 4410', 'hessa@ragnos.kw', '294092100518', '1994-09-21', '2025-01-10', 'Kuwaiti', 'Salmiya, Block 9, St 2', '+965 6618 0099', 620.000, 'day', '09:00 – 17:00', '٠٩:٠٠ – ١٧:٠٠', '11:45 – 12:05 (Dhuhr) & 14:45 – 15:05 (Asr)', '13:15 – 14:00 (Lunch)', 'women', 'active', '/src/assets/images/coach_conditioning_female_1794980175554.jpg');

INSERT INTO staff_members (id, staff_code, full_name_en, full_name_ar, role, specialty_en, specialty_ar, phone, email, civil_id, dob, hire_date, nationality, address, emergency_contact, salary_kwd, shift_type, shift_en, shift_ar, prayer_break_time, meal_break_time, gender_assignment, status, photo_url)
VALUES ('staff-4', 'STF-104', 'Talal Al-Harbi', 'طلال الحربي', 'Trainer', 'Boxing & Metabolic Conditioning', 'الملاكمة واللياقة القلبية', '+965 9732 6509', 'talal@ragnos.kw', '293011500394', '1993-01-15', '2025-03-01', 'Kuwaiti', 'Abu Halifa, Block 2, St 11', '+965 9732 0011', 590.000, 'night', '15:00 – 23:00', '١٥:٠٠ – ٢٣:٠٠', '17:05 – 17:25 (Maghrib) & 18:25 – 18:45 (Isha)', '20:30 – 21:15 (Dinner)', 'men', 'active', '/src/assets/images/coach_boxing_male_1794980176108.jpg');

INSERT INTO staff_members (id, staff_code, full_name_en, full_name_ar, role, specialty_en, specialty_ar, phone, email, civil_id, dob, hire_date, nationality, address, emergency_contact, salary_kwd, shift_type, shift_en, shift_ar, prayer_break_time, meal_break_time, gender_assignment, status)
VALUES ('staff-5', 'STF-105', 'Jasem Al-Kandari', 'جاسم الكندري', 'Reception', 'Front Desk & Member Admissions', 'الاستقبال وتسجيل الأعضاء', '+965 6555 6134', 'jasem@ragnos.kw', '296030800188', '1996-03-08', '2025-06-01', 'Kuwaiti', 'Fahaheel, Block 7, St 5', '+965 5109 0002', 450.000, 'day', '07:00 – 15:00', '٠٧:٠٠ – ١٥:٠٠', '11:45 – 12:05 (Dhuhr)', '12:30 – 13:15 (Lunch)', 'both', 'active');

INSERT INTO staff_members (id, staff_code, full_name_en, full_name_ar, role, specialty_en, specialty_ar, phone, email, civil_id, dob, hire_date, nationality, address, emergency_contact, salary_kwd, shift_type, shift_en, shift_ar, prayer_break_time, meal_break_time, gender_assignment, status)
VALUES ('staff-mekky', 'STF-106', 'Captain Mekky', 'الكابتن مكي', 'Senior Coach', 'Swimming Pool Head Coach (Group & Private)', 'كابتن السباحة الرئيسي (جماعي وخاص)', '+965 6555 6134', 'mekky@ragnos.kw', '288051200612', '1988-05-12', '2024-03-01', 'Egyptian', 'Fahaheel, Makkah St, Bldg 12', '+965 6555 6134', 850.000, 'night', '16:00 – 23:00 (Fri OFF)', '١٦:٠٠ – ٢٣:٠٠ (الجمعة إجازة)', '17:05 – 17:25 (Maghrib)', '20:00 – 20:45 (Dinner)', 'both', 'active');

INSERT INTO staff_members (id, staff_code, full_name_en, full_name_ar, role, specialty_en, specialty_ar, phone, email, civil_id, dob, hire_date, nationality, address, emergency_contact, salary_kwd, shift_type, shift_en, shift_ar, prayer_break_time, meal_break_time, gender_assignment, status)
VALUES ('staff-vishnu', 'STF-107', 'Captain Vishnu', 'الكابتن فيشنو', 'Trainer', 'Swimming Pool Coach (Mon / Wed / Sat)', 'مدرب السباحة (الإثنين / الأربعاء / السبت)', '+965 6555 6134', 'vishnu@ragnos.kw', '292071400338', '1992-07-14', '2024-09-01', 'Indian', 'Mahboula, Block 1, St 104', '+965 6555 6134', 680.000, 'day', '10:00 – 18:00 (Mon/Wed/Sat Pool)', '١٠:٠٠ – ١٨:٠٠ (المسبح إثنين/أربعاء/سبت)', '11:45 – 12:00', '13:30 – 14:15 (Lunch)', 'both', 'active');

INSERT INTO staff_members (id, staff_code, full_name_en, full_name_ar, role, specialty_en, specialty_ar, phone, email, civil_id, dob, hire_date, nationality, address, emergency_contact, salary_kwd, shift_type, shift_en, shift_ar, prayer_break_time, meal_break_time, gender_assignment, status)
VALUES ('staff-nahed', 'STF-108', 'Cap. Nahed', 'الكابتن ناهد', 'Trainer', 'Fit Kids Fitness Classes (Ages 5–15 Years)', 'مدربة اللياقة للأطفال (٥ – ١٥ سنة)', '+965 6555 6134', 'nahed@ragnos.kw', '291100500877', '1991-10-05', 'Kuwaiti', 'Sabah Al-Salem, Block 5, St 8', '+965 6555 6134', 650.000, 'night', '15:00 – 22:00 (Kids: Mon/Wed/Sat 6–7 PM)', '١٥:٠٠ – ٢٢:٠٠ (الأطفال: إثنين/أربعاء/سبت ٦–٧ م)', '17:05 – 17:25 (Maghrib)', '19:45 – 20:30 (Dinner)', 'both', 'active');

-- 6. Members (Numeric Member IDs 1001..1008 + Referral Source)
INSERT INTO members (id, member_code, full_name_en, full_name_ar, phone, civil_id, dob, occupation, address, nationality, gender, emergency_contact, plan_id, start_date, end_date, status, freeze_days_used, assigned_trainer_id, zkteco_pin, face_enrolled, face_enrolled_at, referral_source, created_at)
VALUES ('mem-1', '1001', 'Fahad Al-Mutairi', 'فهد المطيري', '+965 9912 3456', '293041500812', '1993-04-15', 'Petroleum Engineer', 'Salmiya, Block 10, St 4', 'Kuwaiti', 'men', '+965 9900 1212', 'plan-spec-1y-6m', '2026-09-01', '2028-02-28', 'active', 0, 'staff-2', '1001', 1, '2026-09-01 09:00', 'instagram', '2026-09-01');

INSERT INTO members (id, member_code, full_name_en, full_name_ar, phone, civil_id, dob, occupation, address, nationality, gender, emergency_contact, plan_id, start_date, end_date, status, freeze_days_used, assigned_trainer_id, zkteco_pin, face_enrolled, face_enrolled_at, referral_source, created_at)
VALUES ('mem-2', '1002', 'Dalal Al-Rashed', 'دلال الراشد', '+965 6684 2219', '296112201433', '1996-11-22', 'Architect', 'Jabriya, Block 6, St 12', 'Kuwaiti', 'women', '+965 6601 7788', 'plan-spec-1y-6m', '2026-05-10', '2027-11-06', 'active', 4, 'staff-3', '1002', 1, '2026-05-10 10:00', 'friend_referral', '2026-05-10');

INSERT INTO members (id, member_code, full_name_en, full_name_ar, phone, civil_id, dob, occupation, address, nationality, gender, emergency_contact, plan_id, start_date, end_date, status, freeze_days_used, assigned_trainer_id, zkteco_pin, face_enrolled, face_enrolled_at, referral_source, created_at)
VALUES ('mem-3', '1003', 'Abdulrahman Al-Otaibi', 'عبدالرحمن العتيبي', '+965 5541 9082', '291080300591', '1991-08-03', 'Banking Analyst', 'Hawalli, Beirut St, Bldg 14', 'Kuwaiti', 'men', '+965 5500 3311', 'plan-male-3m-1m', '2026-07-26', '2026-11-23', 'active', 0, 'staff-4', '1003', 1, '2026-07-26 11:00', 'google_maps', '2026-07-26');

INSERT INTO members (id, member_code, full_name_en, full_name_ar, phone, civil_id, address, nationality, gender, emergency_contact, plan_id, start_date, end_date, status, freeze_days_used, assigned_trainer_id, zkteco_pin, face_enrolled, face_enrolled_at, referral_source, created_at)
VALUES ('mem-4', '1004', 'Shaikha Al-Enezi', 'شيخة العنزي', '+965 9711 4480', '298031900244', 'Mishref, Block 3, St 9', 'Kuwaiti', 'women', '+965 9988 2200', 'plan-spec-1m-1w', '2026-10-15', '2026-11-21', 'active', 0, 'staff-3', '1004', 1, '2026-10-15 12:00', 'tiktok', '2026-10-15');

INSERT INTO members (id, member_code, full_name_en, full_name_ar, phone, civil_id, address, nationality, gender, emergency_contact, plan_id, start_date, end_date, status, freeze_days_used, assigned_trainer_id, zkteco_pin, face_enrolled, face_enrolled_at, referral_source, created_at)
VALUES ('mem-5', '1005', 'Yousef Al-Dosari', 'يوسف الدوسري', '+965 6502 7731', '290121100904', 'Sabah Al-Salem, Block 8', 'Kuwaiti', 'men', '+965 6500 8822', 'plan-male-1m-1m', '2026-09-05', '2026-11-04', 'expired', 0, 'staff-2', '1005', 1, '2026-09-05 14:00', 'walk_in', '2026-09-05');

INSERT INTO members (id, member_code, full_name_en, full_name_ar, phone, civil_id, address, nationality, gender, emergency_contact, plan_id, start_date, end_date, status, freeze_days_used, frozen_at, assigned_trainer_id, zkteco_pin, face_enrolled, face_enrolled_at, referral_source, created_at)
VALUES ('mem-6', '1006', 'Reem Al-Ghanim', 'ريم الغانم', '+965 9934 5567', '295070800319', 'Sharq, Gulf Rd Tower 3', 'Kuwaiti', 'women', '+965 9934 0011', 'plan-spec-6m-45d', '2026-07-15', '2027-02-25', 'frozen', 10, '2026-11-10', 'staff-3', '1006', 1, '2026-07-15 15:00', 'instagram', '2026-07-15');

INSERT INTO members (id, member_code, full_name_en, full_name_ar, phone, civil_id, address, nationality, gender, emergency_contact, plan_id, start_date, end_date, status, freeze_days_used, assigned_trainer_id, zkteco_pin, face_enrolled, face_enrolled_at, referral_source, created_at)
VALUES ('mem-7', '1007', 'Omar Mansour', 'عمر منصور', '+965 5019 8844', '289012400762', 'Salmiya, Block 2, St 15', 'Egyptian', 'men', '+965 5019 0001', 'plan-spec-2m-1m', '2026-11-01', '2027-01-30', 'active', 0, 'staff-4', '1007', 1, '2026-11-01 09:30', 'snapchat', '2026-11-01');

INSERT INTO members (id, member_code, full_name_en, full_name_ar, phone, civil_id, address, nationality, gender, emergency_contact, plan_id, start_date, end_date, status, freeze_days_used, assigned_trainer_id, zkteco_pin, face_enrolled, face_enrolled_at, referral_source, created_at)
VALUES ('mem-8', '1008', 'Lulwa Al-Khaled', 'لولوة الخالد', '+965 6044 1920', '299091000488', 'Bayan, Block 7, St 3', 'Kuwaiti', 'women', '+965 9911 8877', 'plan-spec-3m-3m', '2026-11-12', '2027-05-11', 'active', 0, 'staff-3', '1008', 1, '2026-11-12 10:15', 'promotion', '2026-11-12');

-- 7. ZKTeco Gate Devices
INSERT INTO zkteco_devices (id, name_en, name_ar, serial_number, model, ip_address, port, protocol, section, direction, relay_duration_sec, max_verify_ms, min_confidence_percent, allow_reentry_same_day, status, last_heartbeat, last_sync_at, enrolled_count)
VALUES ('zk-men-gate', 'Men Main Gate · SpeedFace-V5L', 'بوابة الرجال الرئيسية · SpeedFace-V5L', 'CLXE224160088', 'ZKTeco SpeedFace-V5L [P]', '192.168.10.201', 4370, 'adms_push', 'men', 'both', 3, 1000, 85, 1, 'online', '2026-11-17 10:28:40', '2026-11-17 09:00:00', 8);

INSERT INTO zkteco_devices (id, name_en, name_ar, serial_number, model, ip_address, port, protocol, section, direction, relay_duration_sec, max_verify_ms, min_confidence_percent, allow_reentry_same_day, status, last_heartbeat, last_sync_at, enrolled_count)
VALUES ('zk-women-gate', 'Women Gate · ProFace-X', 'بوابة السيدات · ProFace-X', 'CKEY231980042', 'ZKTeco ProFace-X [TD]', '192.168.10.202', 4370, 'adms_push', 'women', 'both', 3, 1000, 85, 1, 'online', '2026-11-17 10:28:38', '2026-11-17 09:00:00', 8);

-- 8. Attendance Records
INSERT INTO attendance_records (id, member_id, member_code, member_name_en, member_name_ar, gender, attendance_date, check_in_time, check_out_time, verified_by, status, source, gate_device_id, gate_device_name, gate_latency_ms, check_out_source, check_out_device_name, check_out_latency_ms)
VALUES ('att-1', 'mem-1', '1001', 'Fahad Al-Mutairi', 'فهد المطيري', 'men', '2026-11-17', '06:45', '08:10', 'Front Desk', 'checked_out', 'manual_desk', 'zk-men-gate', 'Men Main Gate · SpeedFace-V5L', 210, 'manual_desk', 'Front Desk', 192);

INSERT INTO attendance_records (id, member_id, member_code, member_name_en, member_name_ar, gender, attendance_date, check_in_time, verified_by, status, source, gate_device_id, gate_device_name, gate_latency_ms)
VALUES ('att-2', 'mem-2', '1002', 'Dalal Al-Rashed', 'دلال الراشد', 'women', '2026-11-17', '08:20', 'Front Desk', 'checked_in', 'manual_desk', 'zk-women-gate', 'Women Gate · ProFace-X', 198);

INSERT INTO attendance_records (id, member_id, member_code, member_name_en, member_name_ar, gender, attendance_date, check_in_time, verified_by, status, source, gate_device_id, gate_device_name, gate_latency_ms)
VALUES ('att-3', 'mem-7', '1007', 'Omar Mansour', 'عمر منصور', 'men', '2026-11-17', '09:05', 'Front Desk', 'checked_in', 'manual_desk', 'zk-men-gate', 'Men Main Gate · SpeedFace-V5L', 215);

INSERT INTO attendance_records (id, member_id, member_code, member_name_en, member_name_ar, gender, attendance_date, check_in_time, verified_by, status, source, gate_device_id, gate_device_name, gate_latency_ms)
VALUES ('att-4', 'mem-8', '1008', 'Lulwa Al-Khaled', 'لولوة الخالد', 'women', '2026-11-17', '09:30', 'Front Desk', 'checked_in', 'manual_desk', 'zk-women-gate', 'Women Gate · ProFace-X', 204);

INSERT INTO attendance_records (id, member_id, member_code, member_name_en, member_name_ar, gender, attendance_date, check_in_time, check_out_time, verified_by, status, source)
VALUES ('att-5', 'mem-3', '1003', 'Abdulrahman Al-Otaibi', 'عبدالرحمن العتيبي', 'men', '2026-11-16', '18:10', '19:40', 'Bader Al-Ajmi', 'checked_out', 'manual_desk');

-- 9. ZKTeco Gate Events
INSERT INTO zkteco_gate_events (id, device_id, device_name_en, device_name_ar, serial_number, event_timestamp, event_type, check_in_time, check_out_time, member_id, member_code, zkteco_pin, member_name_en, member_name_ar, member_gender, confidence_percent, response_time_ms, decision, reason_code, message_en, message_ar, relay_command, attendance_record_id)
VALUES ('zke-0', 'zk-men-gate', 'Men Main Gate · SpeedFace-V5L', 'بوابة الرجال الرئيسية · SpeedFace-V5L', 'CLXE224160088', '2026-11-17 08:10:04', 'CHECK_OUT', '06:45', '08:10', 'mem-1', '1001', '1001', 'Fahad Al-Mutairi', 'فهد المطيري', 'men', 98.7, 192, 'OPENED', 'CHECKOUT_VERIFIED', 'Checked out in 192ms (in at 06:45) — exit gate opened for 3s.', 'تم تسجيل الخروج خلال 192 مللي ثانية (الدخول 06:45) — فُتحت بوابة الخروج لمدة 3 ثوانٍ.', 'CMD:DOOR_OPEN_RELAY_1', 'att-1');

INSERT INTO zkteco_gate_events (id, device_id, device_name_en, device_name_ar, serial_number, event_timestamp, event_type, check_in_time, member_id, member_code, zkteco_pin, member_name_en, member_name_ar, member_gender, confidence_percent, response_time_ms, decision, reason_code, message_en, message_ar, relay_command, attendance_record_id)
VALUES ('zke-1', 'zk-men-gate', 'Men Main Gate · SpeedFace-V5L', 'بوابة الرجال الرئيسية · SpeedFace-V5L', 'CLXE224160088', '2026-11-17 09:05:11', 'CHECK_IN', '09:05', 'mem-7', '1007', '1007', 'Omar Mansour', 'عمر منصور', 'men', 98.4, 215, 'OPENED', 'ACTIVE_VERIFIED', 'Checked in & verified in 215ms — gate opened for 3s.', 'تم تسجيل الدخول والتحقق خلال 215 مللي ثانية — فُتحت البوابة لمدة 3 ثوانٍ.', 'CMD:DOOR_OPEN_RELAY_1', 'att-3');

INSERT INTO zkteco_gate_events (id, device_id, device_name_en, device_name_ar, serial_number, event_timestamp, event_type, member_id, member_code, zkteco_pin, member_name_en, member_name_ar, member_gender, confidence_percent, response_time_ms, decision, reason_code, message_en, message_ar, relay_command)
VALUES ('zke-2', 'zk-men-gate', 'Men Main Gate · SpeedFace-V5L', 'بوابة الرجال الرئيسية · SpeedFace-V5L', 'CLXE224160088', '2026-11-17 09:42:08', 'DENIED', 'mem-5', '1005', '1005', 'Yousef Al-Dosari', 'يوسف الدوسري', 'men', 97.1, 188, 'DENIED', 'EXPIRED', 'Membership expired on 2026-11-04 — gate will NOT open.', 'انتهت صلاحية العضوية في 2026-11-04 — لن تفتح البوابة.', 'CMD:KEEP_LOCKED');

INSERT INTO zkteco_gate_events (id, device_id, device_name_en, device_name_ar, serial_number, event_timestamp, event_type, check_in_time, member_id, member_code, zkteco_pin, member_name_en, member_name_ar, member_gender, confidence_percent, response_time_ms, decision, reason_code, message_en, message_ar, relay_command, attendance_record_id)
VALUES ('zke-3', 'zk-women-gate', 'Women Gate · ProFace-X', 'بوابة السيدات · ProFace-X', 'CKEY231980042', '2026-11-17 09:30:04', 'CHECK_IN', '09:30', 'mem-8', '1008', '1008', 'Lulwa Al-Khaled', 'لولوة الخالد', 'women', 99.1, 204, 'OPENED', 'ACTIVE_VERIFIED', 'Checked in & verified in 204ms — gate opened for 3s.', 'تم تسجيل الدخول والتحقق خلال 204 مللي ثانية — فُتحت البوابة لمدة 3 ثوانٍ.', 'CMD:DOOR_OPEN_RELAY_1', 'att-4');

-- 10. Inventory Items (Numeric SKUs 4001..4005)
INSERT INTO inventory_items (id, sku, name_en, name_ar, category, purchase_price_kwd, selling_price_kwd, stock, low_stock_threshold, batch_number, expiry_date, is_active)
VALUES ('inv-1', '4001', 'Gold Whey Isolate 2kg', 'واي بروتين أيزوليت ٢ كجم', 'Protein', 16.500, 24.500, 18, 6, 'KW-26-B14', '2027-08-30', 1);

INSERT INTO inventory_items (id, sku, name_en, name_ar, category, purchase_price_kwd, selling_price_kwd, stock, low_stock_threshold, batch_number, expiry_date, is_active)
VALUES ('inv-2', '4002', 'Micronized Creatine 300g', 'كرياتين مونوهيدرات ٣٠٠ جم', 'Creatine', 5.250, 9.750, 4, 8, 'KW-26-C09', '2027-11-15', 1);

INSERT INTO inventory_items (id, sku, name_en, name_ar, category, purchase_price_kwd, selling_price_kwd, stock, low_stock_threshold, batch_number, expiry_date, is_active)
VALUES ('inv-3', '4003', 'Electrolyte Hydration Mix', 'مزيج الأملاح والترطيب', 'Supplements', 6.000, 11.250, 14, 5, 'KW-26-S22', '2027-04-20', 1);

INSERT INTO inventory_items (id, sku, name_en, name_ar, category, purchase_price_kwd, selling_price_kwd, stock, low_stock_threshold, batch_number, expiry_date, is_active)
VALUES ('inv-4', '4004', 'Ragnos Pro Lifting Straps', 'أربطة رفع الأثقال الاحترافية', 'Accessories', 3.100, 6.500, 3, 5, 'KW-26-A05', '2030-01-01', 1);

INSERT INTO inventory_items (id, sku, name_en, name_ar, category, purchase_price_kwd, selling_price_kwd, stock, low_stock_threshold, batch_number, expiry_date, is_active)
VALUES ('inv-5', '4005', 'Insulated Steel Shaker 750ml', 'شيكر ستيل عازل للحرارة ٧٥٠ مل', 'Accessories', 2.800, 5.500, 22, 8, 'KW-26-A11', '2030-01-01', 1);

-- 11. Lockers
INSERT INTO lockers (id, locker_number, gender, status, assigned_member_id, monthly_fee_kwd, deposit_kwd, start_date, end_date)
VALUES ('loc-1', 'M-101', 'men', 'occupied', 'mem-1', 5.000, 10.000, '2026-09-01', '2027-09-01');
INSERT INTO lockers (id, locker_number, gender, status, assigned_member_id, monthly_fee_kwd, deposit_kwd, start_date, end_date)
VALUES ('loc-2', 'M-102', 'men', 'occupied', 'mem-3', 5.000, 10.000, '2026-08-25', '2026-11-23');
INSERT INTO lockers (id, locker_number, gender, status, monthly_fee_kwd, deposit_kwd)
VALUES ('loc-3', 'M-103', 'men', 'available', 5.000, 10.000);
INSERT INTO lockers (id, locker_number, gender, status, monthly_fee_kwd, deposit_kwd)
VALUES ('loc-4', 'M-104', 'men', 'available', 5.000, 10.000);
INSERT INTO lockers (id, locker_number, gender, status, monthly_fee_kwd, deposit_kwd)
VALUES ('loc-5', 'M-105', 'men', 'maintenance', 5.000, 10.000);
INSERT INTO lockers (id, locker_number, gender, status, monthly_fee_kwd, deposit_kwd)
VALUES ('loc-6', 'M-106', 'men', 'available', 5.000, 10.000);

INSERT INTO lockers (id, locker_number, gender, status, assigned_member_id, monthly_fee_kwd, deposit_kwd, start_date, end_date)
VALUES ('loc-7', 'W-201', 'women', 'occupied', 'mem-8', 5.000, 10.000, '2026-11-12', '2027-02-10');
INSERT INTO lockers (id, locker_number, gender, status, assigned_member_id, monthly_fee_kwd, deposit_kwd, start_date, end_date)
VALUES ('loc-8', 'W-202', 'women', 'occupied', 'mem-2', 5.000, 10.000, '2026-05-10', '2027-05-10');
INSERT INTO lockers (id, locker_number, gender, status, monthly_fee_kwd, deposit_kwd)
VALUES ('loc-9', 'W-203', 'women', 'available', 5.000, 10.000);
INSERT INTO lockers (id, locker_number, gender, status, monthly_fee_kwd, deposit_kwd)
VALUES ('loc-10', 'W-204', 'women', 'available', 5.000, 10.000);
INSERT INTO lockers (id, locker_number, gender, status, monthly_fee_kwd, deposit_kwd)
VALUES ('loc-11', 'W-205', 'women', 'available', 5.000, 10.000);
INSERT INTO lockers (id, locker_number, gender, status, monthly_fee_kwd, deposit_kwd)
VALUES ('loc-12', 'W-206', 'women', 'maintenance', 5.000, 10.000);

-- 12. Support Tickets (Numeric Ticket IDs 3001..3002)
INSERT INTO support_tickets (id, ticket_number, category, priority, status, subject, description, affected_module, device_serial, contact_name, contact_phone, system_context, created_by_role, created_at, updated_at)
VALUES ('tkt-101', '3001', 'zkteco_hardware', 'high', 'resolved', 'Reception attendance photo sync check for Salmiya branch', 'Confirm attendance photo logs and instant check-out timestamps sync cleanly.', 'Attendance Monitor', 'CLXE224160088', 'Khalid Al-Mutawa', '+965 6555 6134', 'Ragnos GymOS v2.6.0 · Reception Desk', 'admin', '2026-11-15 11:20', '2026-11-16 09:15');

INSERT INTO support_ticket_replies (id, ticket_id, author_name, author_role, message, created_at)
VALUES ('rep-1', 'tkt-101', 'Ragnos Engineering Support', 'ragnos_support', 'Verified photo sync and instant check-out logging across front desk terminals.', '2026-11-16 09:15');

INSERT INTO support_tickets (id, ticket_number, category, priority, status, subject, description, affected_module, contact_name, contact_phone, system_context, created_by_role, created_at, updated_at)
VALUES ('tkt-102', '3002', 'printing_rtl', 'normal', 'open', '80mm thermal receipt paper margin check for Salmiya front desk', 'Please confirm recommended Epson TM-T88VI roll width setting in Print Studio for bilingual Arabic/English receipts.', 'Billing & Receipts', 'Jasem Al-Kandari', '+965 6555 6134', 'Ragnos GymOS v2.6.0 · Reception Terminal #1', 'reception', '2026-11-17 08:40', '2026-11-17 08:40');

-- 13. Inventory Adjustments
INSERT INTO inventory_adjustments (id, item_id, item_name_en, item_name_ar, delta, reason, adjusted_by, created_at, is_cancelled)
VALUES ('adj-1', 'inv-1', 'Gold Whey Isolate 2kg', 'واي بروتين أيزوليت ٢ كجم', 20, 'Supplier Delivery — Salmiya Warehouse', 'Noura Al-Subaie', '2026-11-14T10:00:00+03:00', 0);

INSERT INTO inventory_adjustments (id, item_id, item_name_en, item_name_ar, delta, reason, adjusted_by, created_at, is_cancelled)
VALUES ('adj-2', 'inv-2', 'Micronized Creatine 300g', 'كرياتين مونوهيدرات ٣٠٠ جم', -2, 'Counter Sale — Receipts 10002/10003', 'Jasem Al-Kandari', '2026-11-16T18:00:00+03:00', 0);

-- 14. Receipts & Receipt Items (Numeric Receipt # 10001..10004, Split Payment Breakdowns, Membership Dates, Zero Discounts)
INSERT INTO receipts (id, receipt_number, created_at, member_id, member_name_en, member_name_ar, member_code, member_phone, member_gender, membership_start_date, membership_end_date, subtotal_kwd, discount_kwd, tax_rate_percent, tax_amount_kwd, locker_deposit_kwd, grand_total_kwd, paid_amount_kwd, payment_method, cash_kwd, knet_kwd, card_kwd, bank_transfer_kwd, status, format, created_by_role, created_by_name, gym_snapshot_json)
VALUES ('rec-1', '10001', '2026-11-17T09:10:00+03:00', 'mem-8', 'Lulwa Al-Khaled', 'لولوة الخالد', '1008', '+965 6044 1920', 'women', '2026-11-12', '2027-05-11', 70.000, 0.000, 0, 0.000, 10.000, 80.000, 80.000, 'split', 30.000, 50.000, 0.000, 0.000, 'PAID', 'A4', 'admin', 'Noura Al-Subaie', '{"gymNameEn":"Stretch Fitness Center","gymNameAr":"سترتش فتنس سنتر","phone":"+965 6555 6134"}');

INSERT INTO receipt_items (id, receipt_id, category, description_en, description_ar, quantity, unit_price_kwd)
VALUES ('li-1', 'rec-1', 'membership', 'Quarterly Membership (90 Days)', 'اشتراك ربع سنوي (٩٠ يوم)', 1, 65.000);
INSERT INTO receipt_items (id, receipt_id, category, description_en, description_ar, quantity, unit_price_kwd)
VALUES ('li-2', 'rec-1', 'admission_fee', 'New Member Registration Fee', 'رسوم التسجيل لعضو جديد', 1, 5.000);

INSERT INTO receipts (id, receipt_number, created_at, member_id, member_name_en, member_name_ar, member_code, member_phone, member_gender, membership_start_date, membership_end_date, subtotal_kwd, discount_kwd, tax_rate_percent, tax_amount_kwd, locker_deposit_kwd, grand_total_kwd, paid_amount_kwd, payment_method, cash_kwd, knet_kwd, card_kwd, bank_transfer_kwd, status, format, created_by_role, created_by_name, gym_snapshot_json)
VALUES ('rec-2', '10002', '2026-11-16T17:45:00+03:00', 'mem-7', 'Omar Mansour', 'عمر منصور', '1007', '+965 5019 8844', 'men', '2026-11-01', '2027-01-30', 89.500, 0.000, 0, 0.000, 0.000, 89.500, 89.500, 'knet', 0.000, 89.500, 0.000, 0.000, 'PAID', 'A4', 'reception', 'Jasem Al-Kandari', '{"gymNameEn":"Stretch Fitness Center","gymNameAr":"سترتش فتنس سنتر","phone":"+965 6555 6134"}');

INSERT INTO receipt_items (id, receipt_id, category, description_en, description_ar, quantity, unit_price_kwd)
VALUES ('li-3', 'rec-2', 'membership', 'Quarterly Membership', 'اشتراك ربع سنوي', 1, 65.000);
INSERT INTO receipt_items (id, receipt_id, category, description_en, description_ar, quantity, unit_price_kwd, inventory_item_id)
VALUES ('li-4', 'rec-2', 'protein', 'Whey Isolate 2kg (Chocolate)', 'واي بروتين أيزوليت ٢ كجم', 1, 24.500, 'inv-1');

INSERT INTO receipts (id, receipt_number, created_at, member_id, member_name_en, member_name_ar, member_code, member_phone, member_gender, membership_start_date, membership_end_date, subtotal_kwd, discount_kwd, tax_rate_percent, tax_amount_kwd, locker_deposit_kwd, grand_total_kwd, paid_amount_kwd, payment_method, cash_kwd, knet_kwd, card_kwd, bank_transfer_kwd, status, format, created_by_role, created_by_name, gym_snapshot_json)
VALUES ('rec-3', '10003', '2026-11-15T12:20:00+03:00', 'mem-3', 'Abdulrahman Al-Otaibi', 'عبدالرحمن العتيبي', '1003', '+965 5541 9082', 'men', '2026-07-26', '2026-11-23', 24.750, 0.000, 0, 0.000, 0.000, 24.750, 24.750, 'cash', 24.750, 0.000, 0.000, 0.000, 'PAID', '80mm', 'admin', 'Noura Al-Subaie', '{"gymNameEn":"Stretch Fitness Center","gymNameAr":"سترتش فتنس سنتر","phone":"+965 6555 6134"}');

INSERT INTO receipt_items (id, receipt_id, category, description_en, description_ar, quantity, unit_price_kwd)
VALUES ('li-5', 'rec-3', 'locker', 'Private Locker Rental (3 Months)', 'إيجار خزانة خاصة (٣ أشهر)', 1, 15.000);
INSERT INTO receipt_items (id, receipt_id, category, description_en, description_ar, quantity, unit_price_kwd, inventory_item_id)
VALUES ('li-6', 'rec-3', 'creatine', 'Micronized Creatine 300g', 'كرياتين مونوهيدرات ٣٠٠ جم', 1, 9.750, 'inv-2');

INSERT INTO receipts (id, receipt_number, created_at, member_id, member_name_en, member_name_ar, member_code, member_phone, member_gender, membership_start_date, membership_end_date, subtotal_kwd, discount_kwd, tax_rate_percent, tax_amount_kwd, locker_deposit_kwd, grand_total_kwd, paid_amount_kwd, payment_method, cash_kwd, knet_kwd, card_kwd, bank_transfer_kwd, status, format, created_by_role, created_by_name, gym_snapshot_json)
VALUES ('rec-4', '10004', '2026-11-14T19:00:00+03:00', 'mem-1', 'Fahad Al-Mutairi', 'فهد المطيري', '1001', '+965 9912 3456', 'men', '2026-09-01', '2028-02-28', 250.000, 0.000, 0, 0.000, 0.000, 250.000, 250.000, 'knet', 0.000, 250.000, 0.000, 0.000, 'PAID', 'A4', 'admin', 'Noura Al-Subaie', '{"gymNameEn":"Stretch Fitness Center","gymNameAr":"سترتش فتنس سنتر","phone":"+965 6555 6134"}');

INSERT INTO receipt_items (id, receipt_id, category, description_en, description_ar, quantity, unit_price_kwd)
VALUES ('li-7', 'rec-4', 'membership', 'Gold VIP Membership', 'العضوية الذهبية VIP', 1, 250.000);

-- 15. Staff Attendance
INSERT INTO staff_attendance (id, staff_id, staff_code, staff_name_en, staff_name_ar, role, shift_type, attendance_date, login_time, prayer_break_start, prayer_break_end, meal_break_type, meal_break_start, meal_break_end, status)
VALUES ('satt-1', 'staff-1', 'STF-101', 'Noura Al-Subaie', 'نورة السبيعي', 'Manager', 'day', '2026-11-17', '08:02', '11:46', '12:03', 'lunch', '13:02', '13:44', 'active');

INSERT INTO staff_attendance (id, staff_id, staff_code, staff_name_en, staff_name_ar, role, shift_type, attendance_date, login_time, prayer_break_start, prayer_break_end, meal_break_type, meal_break_start, status)
VALUES ('satt-2', 'staff-5', 'STF-105', 'Jasem Al-Kandari', 'جاسم الكندري', 'Reception', 'day', '2026-11-17', '06:58', '11:45', '12:01', 'lunch', '12:30', 'active');

INSERT INTO staff_attendance (id, staff_id, staff_code, staff_name_en, staff_name_ar, role, shift_type, attendance_date, login_time, logout_time, prayer_break_start, prayer_break_end, meal_break_type, meal_break_start, meal_break_end, status)
VALUES ('satt-3', 'staff-2', 'STF-102', 'Bader Al-Ajmi', 'بدر العجمي', 'Senior Coach', 'night', '2026-11-16', '14:55', '23:04', '17:06', '17:22', 'dinner', '20:05', '20:42', 'completed');

-- 16. Personal Training Assignments & Logs
INSERT INTO pt_assignments (id, member_id, client_type, category, session_duration_mins, trainer_id, package_name_en, package_name_ar, total_sessions, completed_sessions, price_kwd, start_date, goal_en, goal_ar, status)
VALUES ('pt-1', 'mem-1', 'member', 'gym_adult', 45, 'staff-2', '12 Sessions Gym PT (Member · 45 Min)', 'باقة ١٢ جلسة تدريب شخصي (عضو · ٤٥ دقيقة)', 12, 5, 100.000, '2026-10-20', 'Strength & Body Recomposition', 'القوة البدنية وتحسين الكتلة العضلية', 'active');

INSERT INTO pt_assignments (id, member_id, client_type, category, session_duration_mins, trainer_id, package_name_en, package_name_ar, total_sessions, completed_sessions, price_kwd, start_date, goal_en, goal_ar, status)
VALUES ('pt-2', 'mem-2', 'member', 'swimming_private', 45, 'staff-mekky', '10 Sessions Private Swimming (45 Min)', 'باقة ١٠ جلسات سباحة خاصة (٤٥ دقيقة)', 10, 4, 80.000, '2026-11-01', 'Freestyle Technique & Stamina', 'إتقان السباحة الحرة ورفع التحمل', 'active');

INSERT INTO pt_assignments (id, member_id, client_type, category, session_duration_mins, trainer_id, package_name_en, package_name_ar, total_sessions, completed_sessions, price_kwd, start_date, goal_en, goal_ar, status)
VALUES ('pt-3', 'mem-7', 'member', 'gym_adult', 45, 'staff-4', '10 Sessions Gym PT (Member · 45 Min)', 'باقة ١٠ جلسات تدريب شخصي (عضو · ٤٥ دقيقة)', 10, 3, 80.000, '2026-11-03', 'Endurance & Boxing Conditioning', 'تطوير التحمل واللياقة القتالية', 'active');

INSERT INTO pt_assignments (id, member_id, client_type, category, session_duration_mins, trainer_id, package_name_en, package_name_ar, total_sessions, completed_sessions, price_kwd, start_date, goal_en, goal_ar, status)
VALUES ('pt-4', 'mem-4', 'member', 'gym_youth', 45, 'staff-nahed', '10 Sessions Youth PT (Below 16Y · 45 Min)', 'باقة ١٠ جلسات تدريب ناشئين (تحت ١٦ سنة · ٤٥ دقيقة)', 10, 2, 50.000, '2026-11-08', 'Youth Mobility & Core Agility', 'المرونة واللياقة البدنية للناشئين', 'active');

INSERT INTO pt_session_logs (id, assignment_id, member_id, trainer_id, session_date, session_time, notes)
VALUES ('ptl-1', 'pt-1', 'mem-1', 'staff-2', '2026-11-17', '07:15', 'Squat 5x5 @ 150kg + Accessory posterior chain');

INSERT INTO pt_session_logs (id, assignment_id, member_id, trainer_id, session_date, session_time, notes)
VALUES ('ptl-2', 'pt-2', 'mem-2', 'staff-3', '2026-11-16', '10:30', 'Thoracic mobility + 20 min HIIT sled push');

-- 17. Academy Programs & Enrollments
INSERT INTO academy_programs (id, name_en, name_ar, discipline, coach_id, gender_eligibility, age_group, classes_count, session_duration_mins, schedule_en, schedule_ar, policy_en, policy_ar, weekly_slots_json, fee_kwd, capacity, is_active)
VALUES ('aca-mekky-8', 'Swimming Pool Group Academy — 8 Classes (2/Wk)', 'أكاديمية السباحة الجماعية — ٨ حصص (حصتان/أسبوع)', 'Swimming Pool', 'staff-mekky', 'both', 'All Ages', 8, 45, 'Sun–Thu & Sat · 6:00–6:45 PM & 7:00–7:45 PM (Fri OFF)', 'الأحد–الخميس والسبت · ٦:٠٠–٦:٤٥ م و ٧:٠٠–٧:٤٥ م (الجمعة إجازة)', 'Session duration 45 minutes · Missed classes are non-refundable.', 'مدة الحصة ٤٥ دقيقة · الحصص الفائتة غير قابلة للاسترجاع.', '{"sun":"6:00–6:45 PM / 7:00–7:45 PM","mon":"6:00–6:45 PM / 7:00–7:45 PM","tue":"6:00–6:45 PM / 7:00–7:45 PM","wed":"6:00–6:45 PM / 7:00–7:45 PM","thu":"6:00–6:45 PM / 7:00–7:45 PM","fri":"OFF","sat":"6:00–6:45 PM / 7:00–7:45 PM"}', 40.000, 15, 1);

INSERT INTO academy_programs (id, name_en, name_ar, discipline, coach_id, gender_eligibility, age_group, classes_count, session_duration_mins, schedule_en, schedule_ar, policy_en, policy_ar, weekly_slots_json, fee_kwd, capacity, is_active)
VALUES ('aca-mekky-12', 'Swimming Pool Group Academy — 12 Classes (3/Wk)', 'أكاديمية السباحة الجماعية — ١٢ حصة (٣ حصص/أسبوع)', 'Swimming Pool', 'staff-mekky', 'both', 'All Ages', 12, 45, 'Sun–Thu & Sat · 6:00–6:45 PM & 7:00–7:45 PM (Fri OFF)', 'الأحد–الخميس والسبت · ٦:٠٠–٦:٤٥ م و ٧:٠٠–٧:٤٥ م (الجمعة إجازة)', 'Session duration 45 minutes · Missed classes are non-refundable.', 'مدة الحصة ٤٥ دقيقة · الحصص الفائتة غير قابلة للاسترجاع.', '{"sun":"6:00–6:45 PM / 7:00–7:45 PM","mon":"6:00–6:45 PM / 7:00–7:45 PM","tue":"6:00–6:45 PM / 7:00–7:45 PM","wed":"6:00–6:45 PM / 7:00–7:45 PM","thu":"6:00–6:45 PM / 7:00–7:45 PM","fri":"OFF","sat":"6:00–6:45 PM / 7:00–7:45 PM"}', 50.000, 15, 1);

INSERT INTO academy_programs (id, name_en, name_ar, discipline, coach_id, gender_eligibility, age_group, classes_count, session_duration_mins, schedule_en, schedule_ar, policy_en, policy_ar, weekly_slots_json, fee_kwd, capacity, is_active)
VALUES ('aca-vishnu-8', 'Swimming Pool Morning Cohort — 8 Classes (2/Wk)', 'أكاديمية السباحة الصباحية — ٨ حصص (حصتان/أسبوع)', 'Swimming Pool', 'staff-vishnu', 'both', 'All Ages', 8, 45, 'Mon / Wed / Sat · 12:00–12:45 PM (Sun/Tue/Thu/Fri OFF)', 'الإثنين / الأربعاء / السبت · ١٢:٠٠–١٢:٤٥ م', 'Session duration 45 minutes · Missed classes are non-refundable.', 'مدة الحصة ٤٥ دقيقة · الحصص الفائتة غير قابلة للاسترجاع.', '{"sun":"OFF","mon":"12:00–12:45 PM","tue":"OFF","wed":"12:00–12:45 PM","thu":"OFF","fri":"OFF","sat":"12:00–12:45 PM"}', 40.000, 12, 1);

INSERT INTO academy_programs (id, name_en, name_ar, discipline, coach_id, gender_eligibility, age_group, classes_count, session_duration_mins, schedule_en, schedule_ar, policy_en, policy_ar, weekly_slots_json, fee_kwd, capacity, is_active)
VALUES ('aca-vishnu-12', 'Swimming Pool Morning Cohort — 12 Classes (3/Wk)', 'أكاديمية السباحة الصباحية — ١٢ حصة (٣ حصص/أسبوع)', 'Swimming Pool', 'staff-vishnu', 'both', 'All Ages', 12, 45, 'Mon / Wed / Sat · 12:00–12:45 PM (Sun/Tue/Thu/Fri OFF)', 'الإثنين / الأربعاء / السبت · ١٢:٠٠–١٢:٤٥ م', 'Session duration 45 minutes · Missed classes are non-refundable.', 'مدة الحصة ٤٥ دقيقة · الحصص الفائتة غير قابلة للاسترجاع.', '{"sun":"OFF","mon":"12:00–12:45 PM","tue":"OFF","wed":"12:00–12:45 PM","thu":"OFF","fri":"OFF","sat":"12:00–12:45 PM"}', 50.000, 12, 1);

INSERT INTO academy_programs (id, name_en, name_ar, discipline, coach_id, gender_eligibility, age_group, classes_count, session_duration_mins, schedule_en, schedule_ar, policy_en, policy_ar, weekly_slots_json, fee_kwd, capacity, is_active)
VALUES ('aca-kids-nahed', 'Fit Kids Fitness Classes — 12 Classes', 'حصص اللياقة للأطفال (Fit Kids) — ١٢ حصة', 'Kids Fitness', 'staff-nahed', 'both', '5–15 yrs', 12, 45, 'Mon / Wed / Sat · 6:00–7:00 PM (Fri OFF)', 'الإثنين / الأربعاء / السبت · ٦:٠٠–٧:٠٠ م (الجمعة إجازة)', '45 min/session · Missed sessions cannot be replaced, transferred, or refunded.', 'مدة الحصة ٤٥ دقيقة · الحصص الفائتة لا تعوض ولا يمكن تحويلها أو استرجاع المبلغ.', '{"sun":"—","mon":"6:00–7:00 PM","tue":"—","wed":"6:00–7:00 PM","thu":"—","fri":"OFF","sat":"6:00–7:00 PM"}', 50.000, 16, 1);

INSERT INTO academy_enrollments (program_id, member_id) VALUES ('aca-mekky-8', 'mem-1');
INSERT INTO academy_enrollments (program_id, member_id) VALUES ('aca-mekky-8', 'mem-8');
INSERT INTO academy_enrollments (program_id, member_id) VALUES ('aca-mekky-12', 'mem-2');
INSERT INTO academy_enrollments (program_id, member_id) VALUES ('aca-mekky-12', 'mem-7');
INSERT INTO academy_enrollments (program_id, member_id) VALUES ('aca-vishnu-8', 'mem-3');
INSERT INTO academy_enrollments (program_id, member_id) VALUES ('aca-vishnu-12', 'mem-4');
INSERT INTO academy_enrollments (program_id, member_id) VALUES ('aca-kids-nahed', 'mem-2');
INSERT INTO academy_enrollments (program_id, member_id) VALUES ('aca-kids-nahed', 'mem-4');
INSERT INTO academy_enrollments (program_id, member_id) VALUES ('aca-kids-nahed', 'mem-8');

-- 18. Daily Visitors (Numeric Codes 2001..2002, Mandatory Civil ID, Plans + Receipts)
INSERT INTO daily_visitors (id, visitor_code, full_name_en, full_name_ar, phone, civil_id, gender, visit_date, valid_until_date, pass_plan, check_in_time, pass_fee_kwd, payment_method, payment_breakdown_json, receipt_id, purpose_en, purpose_ar, status)
VALUES ('vis-1', '2001', 'Meshal Al-Dhafiri', 'مشعل الظفيري', '+965 9876 5432', '294091100321', 'men', '2026-11-17', '2026-11-17', '1_day', '10:15', 5.000, 'knet', '{"cashKwd":0,"knetKwd":5,"cardKwd":0,"bankTransferKwd":0}', 'rec-vis-1', '1 Day Pass', 'تذكرة يوم واحد', 'active');

INSERT INTO daily_visitors (id, visitor_code, full_name_en, full_name_ar, phone, civil_id, gender, visit_date, valid_until_date, pass_plan, check_in_time, check_out_time, pass_fee_kwd, payment_method, payment_breakdown_json, receipt_id, purpose_en, purpose_ar, status)
VALUES ('vis-2', '2002', 'Maha Al-Salem', 'مها السالم', '+965 6622 4411', '296041800712', 'women', '2026-11-17', '2026-11-17', '1_day', '11:00', '12:45', 5.000, 'cash', '{"cashKwd":5,"knetKwd":0,"cardKwd":0,"bankTransferKwd":0}', 'rec-vis-2', 'Guest of Member 1002', 'ضيفة العضوة 1002', 'checked_out');

INSERT INTO receipts (id, receipt_number, created_at, visitor_id, member_name_en, member_name_ar, member_code, member_phone, member_gender, membership_start_date, membership_end_date, subtotal_kwd, discount_kwd, tax_rate_percent, tax_amount_kwd, locker_deposit_kwd, grand_total_kwd, paid_amount_kwd, payment_method, cash_kwd, knet_kwd, card_kwd, bank_transfer_kwd, status, format, created_by_role, created_by_name, gym_snapshot_json)
VALUES ('rec-vis-1', '10005', '2026-11-17T10:15:00+03:00', 'vis-1', 'Meshal Al-Dhafiri', 'مشعل الظفيري', '2001', '+965 9876 5432', 'men', '2026-11-17', '2026-11-17', 5.000, 0.000, 0, 0.000, 0.000, 5.000, 5.000, 'knet', 0.000, 5.000, 0.000, 0.000, 'PAID', '80mm', 'reception', 'Jasem Al-Kandari', '{"gymNameEn":"Stretch Fitness Center","gymNameAr":"سترتش فتنس سنتر","phone":"+965 6555 6134"}');

INSERT INTO receipt_items (id, receipt_id, category, description_en, description_ar, quantity, unit_price_kwd)
VALUES ('li-vis-1', 'rec-vis-1', 'admission_fee', 'Visitor Pass — 1 Day Pass', 'تذكرة زائر — يوم واحد', 1, 5.000);

INSERT INTO receipts (id, receipt_number, created_at, visitor_id, member_name_en, member_name_ar, member_code, member_phone, member_gender, membership_start_date, membership_end_date, subtotal_kwd, discount_kwd, tax_rate_percent, tax_amount_kwd, locker_deposit_kwd, grand_total_kwd, paid_amount_kwd, payment_method, cash_kwd, knet_kwd, card_kwd, bank_transfer_kwd, status, format, created_by_role, created_by_name, gym_snapshot_json)
VALUES ('rec-vis-2', '10006', '2026-11-17T11:00:00+03:00', 'vis-2', 'Maha Al-Salem', 'مها السالم', '2002', '+965 6622 4411', 'women', '2026-11-17', '2026-11-17', 5.000, 0.000, 0, 0.000, 0.000, 5.000, 5.000, 'cash', 5.000, 0.000, 0.000, 0.000, 'PAID', '80mm', 'reception', 'Jasem Al-Kandari', '{"gymNameEn":"Stretch Fitness Center","gymNameAr":"سترتش فتنس سنتر","phone":"+965 6555 6134"}');

INSERT INTO receipt_items (id, receipt_id, category, description_en, description_ar, quantity, unit_price_kwd)
VALUES ('li-vis-2', 'rec-vis-2', 'admission_fee', 'Visitor Pass — 1 Day Pass', 'تذكرة زائر — يوم واحد', 1, 5.000);

-- 19. Notifications
INSERT INTO app_notifications (id, category, title_en, title_ar, body_en, body_ar, created_at, target_section)
VALUES ('not-1', 'financial', 'Receipt Paid in Full', 'تم سداد الإيصال بالكامل', 'Receipt 10001 (KD 80.000) settled (Cash KD 30 + KNET KD 50).', 'تم سداد الإيصال 10001 بمبلغ 80.000 د.ك.', '2026-11-17 09:10', 'billing');

INSERT INTO app_notifications (id, category, title_en, title_ar, body_en, body_ar, created_at, target_section)
VALUES ('not-2', 'membership', 'Membership Expiring Soon', 'عضوية قريبة الانتهاء', 'Shaikha Al-Enezi (1004) expires on 2026-11-21.', 'تنتهي عضوية شيخة العنزي (1004) في 2026-11-21.', '2026-11-17 08:45', 'members');

INSERT INTO app_notifications (id, category, title_en, title_ar, body_en, body_ar, created_at, target_section)
VALUES ('not-3', 'stock', 'Low Stock Alert', 'تنبيه انخفاض المخزون', 'Micronized Creatine 300g is down to 4 units (threshold: 8).', 'كرياتين مونوهيدرات ٣٠٠ جم وصل إلى ٤ وحدات فقط.', '2026-11-17 08:15', 'inventory');

INSERT INTO app_notifications (id, category, title_en, title_ar, body_en, body_ar, created_at, target_section)
VALUES ('not-4', 'training', 'PT Session Completed', 'تم تسجيل جلسة تدريب شخصي', 'Bader Al-Ajmi logged PT session for Fahad Al-Mutairi (5/12).', 'سجّل بدر العجمي جلسة تدريب شخصي لفهد المطيري (٥/١٢).', '2026-11-17 07:30', 'personal_training');

INSERT INTO app_notifications (id, category, title_en, title_ar, body_en, body_ar, created_at, target_section)
VALUES ('not-5', 'attendance', 'Daily Visitor Checked In', 'تسجيل دخول زائر يومي', 'Meshal Al-Dhafiri (2001) checked in at Men Section.', 'تم تسجيل دخول الزائر مشعل الظفيري (2001) بقسم الرجال.', '2026-11-17 10:15', 'visitors');

COMMIT;
