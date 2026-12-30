/**
 * Every table YuhShi has and what happens to a person's rows in it when their account is deleted, and whether they are
 * in "Download my data" (registers/leave.v1.json; owner approved, 2026-12-23; build session M1). The test refuses a
 * table, or a column holding a person's id, that is not here: whoever adds a table says here what it is.
 *
 * - `delete`: the rows go, and everything hanging on them.
 * - `shared`: other people are part of it. The row stays; the person it points at is only "Deleted account".
 * - `money`: kept as long as the law asks for payment records, then deleted.
 * - `safety`: kept while a serious report or a ban needs it, then deleted.
 * - `special`: has its own step in delete.ts, named in `why`.
 * - `none`: holds nothing about a person.
 */
export type What = 'delete' | 'shared' | 'money' | 'safety' | 'special' | 'none';
export interface Plan {
  what: What;
  /** Columns that hold the person's own id. */
  who?: string[];
  /** Other columns that hold somebody's id (staff who decided, the person on the other side): not theirs to take or delete. */
  others?: string[];
  /** Columns holding file keys (text, text[] or json) that go with the row. */
  files?: string[];
  /** When the row was made, for rows that are kept for a time. */
  at?: string;
  /** Left out of the download, and why. */
  notGiven?: string;
  why?: string;
}
const del = (who: string | string[], more: Partial<Plan> = {}): Plan => ({ what: 'delete', who: [who].flat(), ...more });
const shared = (who: string | string[], more: Partial<Plan> = {}): Plan => ({ what: 'shared', who: [who].flat(), ...more });
const money = (who: string | string[], at: string, more: Partial<Plan> = {}): Plan => ({ what: 'money', who: [who].flat(), at, ...more });
const safety = (who: string | string[], at: string, more: Partial<Plan> = {}): Plan => ({ what: 'safety', who: [who].flat(), at, ...more });
const special = (who: string | string[], why: string, more: Partial<Plan> = {}): Plan => ({ what: 'special', who: [who].flat(), why, ...more });
const none = (why: string, others?: string[]): Plan => ({ what: 'none', why, ...(others ? { others } : {}) });
const SECRET = 'It only helps you sign in; giving it out would weaken your account.';

export const plans: Record<string, Plan> = {
  // The account and its ways in
  users: special('id', 'Emptied: only the id stays, so what other people keep still reads "Deleted account".'),
  usernames: special('owner_id', 'Nobody finds the person by it; the name is held for the safety time, then free.'),
  sessions: del('user_id'), passkeys: del('user_id'), outside_accounts: del('user_id'),
  trusted_devices: del('user_id', { notGiven: SECRET }), two_step_tickets: del('user_id', { notGiven: SECRET }), recovery_codes: del('user_id', { notGiven: SECRET }),
  recovery_friends: del(['user_id', 'friend_id']), recovery_requests: del('user_id'), sign_in_codes: del('user_id', { notGiven: SECRET }), sign_in_flows: del('user_id', { notGiven: SECRET }),
  device_approvals: del('user_id', { others: ['approved_by'], notGiven: SECRET }), webauthn_challenges: del('user_id', { notGiven: SECRET }), lock_keys: del('user_id', { notGiven: SECRET }), name_prefills: del('user_id', { notGiven: SECRET }),
  age_checks: del('user_id'), applied_ops: del('user_id', { notGiven: 'A technical list that stops the same change being made twice.' }),
  email_links: none('Hashed sign-in links, gone within the hour.'), outside_pending: none('Hashed sign-in tickets, gone within the hour.'), sign_in_waits: none('Counts wrong tries by a hashed key.'),
  events: special('actor_id', 'Kept: a chain that can’t be changed. It holds ids and times, never words, names or addresses.', { notGiven: 'YuhShi’s tamper-proof record: ids and times only.' }),
  staff: special('user_id', 'A staff account leaves the staff list first.'),
  account_leaving: special('user_id', 'This request itself.', { notGiven: 'The request itself.' }), account_kept: special('user_id', 'What the law needs beside payment records, sealed.', { notGiven: 'Made only after the account is deleted.' }),
  account_bars: none('Hashed addresses of banned accounts; no id.'), account_keep_up: del(['user_id', 'creator_id'], { notGiven: 'Only while an account waits to be deleted.' }), account_reasons: none('Totals for a month; nobody’s name.'), account_files: none('File names waiting to be removed.'), account_downloads: del('user_id', { files: ['parts'], notGiven: 'The download itself.' }),

  // Pictures, videos and sounds
  profile_photos: special('user_id', 'Deleted with their files, except one the other person keeps in a YuhChat or a YuhShi, or one held as evidence.', { files: ['file_key'], others: ['reviewed_by'] }),
  profile_pictures: del('user_id'), photo_settings: del('user_id'),
  media_items: special('owner_id', 'As photos.', { files: ['storage_key'], others: ['reviewed_by'] }),
  sound_checks: del('owner_id', { notGiven: 'What the check heard, second by second.' }),
  video_posts: special('owner_id', 'Deleted with their files, except lessons in a course someone has paid for, and one held as evidence.', { files: ['copies', 'cover_key'] }),
  video_uploads: del('owner_id', { files: ['storage_key'] }), video_upload_pieces: del('owner_id', { files: ['storage_key'], notGiven: 'Pieces of a file still being sent.' }),
  video_comments: del('user_id', { others: ['reply_to'] }), comment_reactions: del('user_id'), comment_pins: none('Which YuhComment was pinned when.'), comment_translations: none('Goes with its YuhComment.'),
  video_reactions: del('user_id'), video_saves: del('user_id'), video_views: del('user_id'), video_hidden: del('user_id'), video_engagement: none('Goes with its video.'), video_translations: none('Goes with its video.'),
  spotlight: none('Goes with its video.', ['chosen_by']), word_versions: del('owner_id'), picture_fingerprints: none('Fingerprints of known harmful pictures.'), picture_prints: del('owner_id', { notGiven: 'A fingerprint of a picture you show, to notice when someone copies it. The picture itself is given.' }),
  saved_lists: del('owner_id'), saved_list_items: none('Goes with its list.'), saved_phrases: del('user_id'), hidden_items: del('user_id'),
  yarn_asks: none('Goes with its YuhYarn.'), yarn_poll_answers: del('user_id'), yarn_reply_settings: none('Goes with its YuhYarn.'), yarn_pauses: del(['user_id', 'creator_id']), kind_pauses: del(['user_id', 'person_id']),
  profile_modes: del('user_id'), mode_videos: none('Goes with its video.'), keep_asks: del(['asker_id', 'person_id']), first_messages: del(['from_id', 'to_id']), yarn_collections: del('owner_id'), yarn_collection_items: none('Goes with its collection.'),
  drops: special('starter_id', 'Withdrawn everywhere, with every file.'), drop_people: special('user_id', 'Removed from YuhDrops other people started, as with Remove Me.', { files: ['clear_key', 'cover_key'] }),
  rights_songs: safety('sent_by', 'created_at', { others: ['decided_by'] }),

  // People
  keep_up_happenings: del('target_id', { notGiven: 'What was new in a course or a shop, when, and how it was before.' }),
  blocks: del(['blocker_id', 'blocked_id'], { others: [] }), keep_up: del(['user_id', 'creator_id']), keep_up_settings: del(['user_id', 'target_id']), keep_in_touch: del(['user_id', 'other_id']),
  notifications: del(['user_id', 'actor_id']), blog_follows: del('user_id'), letter_subscribers: del('user_id'), letter_sends: none('Goes with the address.'),
  chats: shared(['a_id', 'b_id']), chat_messages: shared('sender_id', { why: 'The other person keeps the conversation.' }), chat_sign_settings: del('user_id'), ready_answers: del(['user_id', 'other_id'], { notGiven: 'It waits a few seconds, then it is a message.' }), chat_kind_fine: del(['user_id', 'from_id'], { notGiven: 'Only that someone said your words are fine between you; you can see your own choice in the chat.' }),
  chat_translations: none('Goes with its message.'), chat_versions: none('Earlier words of a message, deleted by themselves.'), chat_staff_looks: none('Which reported message staff looked at.', ['staff_id']),
  exchanges: shared(['asker_id', 'partner_id', 'asked_to'], { others: ['ended_by'] }), exchange_turns: shared('user_id'), swap_rounds: shared('user_id'), turn_wings: shared('user_id'), keepsakes: shared(['a_id', 'b_id'], { others: ['word_by'], why: 'The other person keeps the drawing of the YuhShi, without the name.' }), exchange_video_yes: shared('user_id'), welcomers: del('user_id'), quilts: none('The shared pictures, and when each began.'), quilt_patches: del('user_id'), voice_clips: del('user_id'), twin_days: none('Two cities paired for a day, and the staff who made and approved it.', ['made_by', 'decided_by']), opening_told: del('user_id', { notGiven: 'Only that you were told your country is open.' }), welcomer_steps: safety('user_id', 'at', { others: ['staff_id'], notGiven: 'Decisions of staff about volunteering; the reason was told to you.' }), exchange_reads: none('Which YuhShis of new people staff read, as part of their work.', ['staff_id']), passport_memories: del('user_id'), passport_covers: del('user_id'), group_waits: del('user_id'), group_rounds: none('Which game a group played, and when; its people are in group_people.'), group_people: shared('user_id'), group_guesses: shared('by_id', { others: ['of_id'] }), group_wings: shared('by_id', { others: ['of_id'] }), exchange_feedback: del(['user_id', 'about_id'], { notGiven: 'Feedback about a person is private to its writer; yours is in your YuhShis.' }), passport_stamps: del('user_id'),
  now_queue: del('user_id'), now_waitlist: del('user_id', { notGiven: 'Only that you asked to be told when YuhHop opens in your country.' }), now_calls: shared(['a_id', 'b_id'], { others: ['ended_by'], notGiven: 'Only that a call was held; no sound or picture is kept.' }), now_signals: del('to_id', { notGiven: 'Technical messages of a call that has ended.' }), now_evidence: none('Kept with a report, deleted by its own date.'),
  go_rooms: shared('host_id', { others: ['ended_by'] }), go_room_people: del('user_id'),
  pub_streams: del('host_id', { files: ['replay_key'] }), pub_people: del('user_id'), pub_chat: del('user_id'), pub_outside: del('user_id', { notGiven: 'Where your YuhPubs also went out, for 30 days. You can see them under YuhPub replays.' }), pub_outside_saved: del('user_id', { notGiven: 'The stream addresses you kept, by name; their keys are never given.' }), pub_hour_credits: del('user_id'), pub_hour_spent: del('user_id'),
  kin_groups: shared('proposed_by', { others: ['approved_by'] }), kin_members: del('user_id'), kin_posts: special('author_id', 'With replies from others only its words go; without, all of it.', { others: ['hidden_by'] }), kin_replies: del('author_id', { others: ['hidden_by'] }), kin_announcements: none('What YuhShi announced in a YuhKin, and which staff did it.', ['made_by', 'decided_by']),
  yuh_events: del('host_id', { files: ['recording_key'] }), yuh_event_people: del('user_id'), duets: del('maker_id', { others: ['creator_id'] }), room_asks: del('host_id'), room_answers: del('user_id'), room_reactions: del('user_id', { notGiven: 'Shown for a moment in a room, gone within minutes.' }), room_reactions_off: none('Which rooms have reactions off; nobody’s name.'), watch_parties: none('Which video a YuhEvent is watching together; goes with the event.'),
  yuh_spaces: special('founder_id', 'Passes to the person who has helped run it longest, or closes when nobody else is in it.'),
  yuh_space_members: del('user_id'), yuh_space_asks: del(['user_id', 'by_id']), yuh_space_bans: safety('user_id', 'at', { others: ['by_id'] }), yuh_space_channel_seen: del('user_id'), yuh_space_channels: shared('created_by'), yuh_space_contacts: del('from_id'),
  yuh_space_discussions: special('author_id', 'With replies from others only its first words go; without, all of it.', { others: ['hidden_by'] }),
  yuh_space_replies: del('author_id', { others: ['hidden_by'] }), yuh_space_posts: del('author_id', { others: ['hidden_by'] }), yuh_space_messages: del('author_id', { others: ['hidden_by'] }), yuh_space_library: del('added_by'), yuh_space_rooms: shared('opened_by'), yuh_space_room_people: del('user_id'),

  // Learning, exploring, market
  learn_courses: special('teacher_id', 'Closed; stays only for people who have it.', {}), learn_course_lessons: none('Goes with its course.'), learn_course_links: none('Goes with its course.'), learn_link_opens: del('user_id'), learn_enrolments: del('user_id'), learn_classes: none('Goes with its course.'), learn_class_people: del('user_id'), learn_lessons: none('Goes with its video.'), learn_progress: del('user_id'), learn_questions: del('user_id'), learn_ratings: del('user_id', { others: ['target_id'] }),
  explore_experiences: special('host_id', 'Closed and unnamed where someone took part; otherwise deleted.'), explore_sessions: none('Goes with its YuhExplore.'), explore_people: del('user_id'),
  // Inviting friends: the invitations go with their maker; who joined from one goes when either of them leaves.
  invites: del('user_id'), invite_joins: del(['user_id', 'inviter_id']),
  // YuhShi Day: a stamp someone else has still says they met "Deleted account".
  culture_lenses: none('Lenses YuhShi offers, and which staff added them.', ['made_by', 'down_by']), culture_lens_answers: none('What the cultural advisors said, as part of their work.', ['advisor_id']), culture_lens_notes: del('user_id', { others: ['done_by'] }),
  day_people: del('user_id'), day_stamps: del('user_id', { others: ['with_id'] }), day_pauses: none('Which part of YuhShi Day staff paused, and why.', ['by_id', 'resumed_by']),
  market_listings: special('owner_id', 'Taken off sale; stays only for people who have it.', { others: ['culture_checked_by'] }), market_files: { what: 'none', why: 'Goes with its item.', files: ['storage_key'] }, market_previews: { what: 'none', why: 'Goes with its item.', files: ['storage_key'] }, market_changes: none('Goes with its item.'),
  market_pieces: del('owner_id', { files: ['storage_key'], notGiven: 'Pieces of a file still being sent.' }), market_list_items: none('Goes with its list.'), market_owned: del('user_id'), market_sellers: del('user_id', { others: ['first_by', 'approved_by'] }),

  // YuhStore (M3), recording and cuts (M2), switches (M5)
  drop_recordings: shared('started_by', { notGiven: 'Only that a call was recorded for a YuhDrop, and when.' }), drop_record_wants: del('user_id'), drop_cuts: none('Goes with its video; a cut that shows the person clearly is taken down, as Remove me does.'),
  share_links: del('user_id', { notGiven: 'Which platforms you connected and their names there; the keys to them are never given.' }), share_asks: del('user_id'), share_posts: del('user_id', { notGiven: 'Which of your videos you posted where, the platform and the address it got.' }),
  continue_clients: del('owner_id', { others: ['checked_by', 'approved_by'], notGiven: 'The app’s secret is never given; only its fingerprint is kept.' }), continue_grants: del('user_id'), continue_asks: del('user_id', { notGiven: 'One-time asks to continue, gone within 10 minutes.' }), continue_keys: del('user_id', { notGiven: 'The keys a company holds; giving them out would let someone in.' }),
  continue_signing: none('YuhShi’s own signing keys.'), continue_relay: del('user_id'), continue_reports: del('user_id'), continue_logouts: none('Tells a company someone stopped continuing with it; no person’s id.'), continue_staff_log: none('Which staff member checked a company’s app.', ['staff_id']),
  music_seen: none('Partner tracks YuhShi handed out; no person in it.'), music_links: none('A partner’s download links while they last.'), music_events: none('What to tell the music partner, with a code made for the partner, never an id; gone within a day.'), music_uses: none('Goes with its video.'), music_picked: none('Pixabay tracks staff picked.', ['added_by', 'approved_by']),
  feature_switches: none('Which features are open where.'), feature_switch_asks: none('Staff steps.', ['asked_by']), feature_switch_steps: none('Staff steps.', ['by_id']),

  // Money
  market_licences: del('holder_id'), market_licence_asks: del(['asker_id', 'maker_id']),
  market_orders: money(['buyer_id', 'seller_id'], 'created_at', { others: ['decided_by'] }), market_order_steps: none('Goes with its order.', ['by_who']),
  pay_orders: money(['user_id', 'seller_id'], 'created_at'), pay_bundles: money('user_id', 'created_at'), pay_ledger: none('Goes with its order.'), pay_seller_credits: money('user_id', 'at'), pay_plans: del('user_id'), pay_owned: del('user_id'), pay_family: del(['owner_id', 'member_id']), pay_carts: del('user_id'), pay_cart_items: del('user_id'),
  pay_ways: del('user_id'), pay_renewals: del('user_id'), pay_payees: del('user_id'), pay_payee_tries: del('user_id', { notGiven: 'Only how often payout details were tried today.' }),
  pay_payouts: money('user_id', 'created_at'), pay_payout_looks: none('What staff did about a payout that needed a person.', ['by_id']), pay_identity: del('user_id'),
  // The staff page with growth, costs and safety
  control_days: none('Totals for a day by country; nobody’s id.'), control_prices: none('A price staff wrote in.', ['by_id']), control_budgets: none('A budget staff wrote in.', ['by_id']), control_bills: none('A bill staff wrote in.', ['by_id', 'removed_by']), control_nets: none('Countries, not people.'),
  control_use: del('user_id', { notGiven: 'How many characters were translated today; gone tomorrow.' }),
  gift_circles: shared(['starter_id', 'receiver_id']), gift_circle_people: shared('user_id'), gift_circle_parts: money('user_id', 'at'), gift_thanks: del('writer_id'), certificates: del('user_id'), pay_receipt_links: del('user_id', { notGiven: 'Secret addresses; Receipts in YuhWallet shows which still open.' }), gift_album_out: del('user_id', { notGiven: 'What you took out of your album.' }),
  gift_passes: money(['giver_id', 'receiver_id'], 'at'), gift_lots: money('user_id', 'at'), gift_waits: del('user_id'),
  // YuhBusiness (M5): a business goes to its next admin or closes, in its own step.
  orgs: special('owner_id', 'Handed to the longest-serving admin; without one it closes (leaveAllOrgs).'), org_people: del('user_id'), org_plans: none('A business’s plan: its payments are in pay_orders.'),
  // YuhPartners (M5): without its row nothing more is counted for a partner; what was already added is a payment record.
  partners: del('user_id'), partner_links: del('user_id'), partner_customers: del('user_id'), partner_shares: money('user_id', 'due_at'), partner_decisions: none('What staff decided about a partner.', ['by_id']),
  // YuhDev (M5): someone's own account ends in its own step and unused money goes back; a business's goes on with it.
  dev_accounts: special('user_id', 'Their own ends with its keys, and unused money goes back (dropDev). A business’s stays with the business.'), dev_keys: none('Only fingerprints; they end with the account.', ['made_by']), dev_money: money('user_id', 'at'), dev_days: none('Totals of an account.'), dev_decisions: none('What staff decided about a developer account.', ['by_id']),
  // Shops (M5).
  company_pages: none('YuhShi’s own open roles and news, by staff.', ['sent_by']), company_page_steps: none('Staff steps.', ['by_id']),
  tutor_weeks: del('user_id'), tutor_offers: special('tutor_id', 'Closed and unnamed where someone had a lesson; otherwise deleted.'), tutor_lessons: del('learner_id', { others: ['tutor_id'] }), tutor_lesson_people: del('user_id'),
  exhibitions: del('owner_id'), exhibition_works: del('maker_id'), exhibition_steps: none('What staff decided about an exhibition, as part of their work.', ['by_id']),
  portfolios: del('user_id'), portfolio_pieces: del('user_id'), portfolio_pictures: del('user_id', { files: ['storage_key'] }), portfolio_decisions: none('What staff decided about a portfolio.', ['by_id']),
  shops: del('user_id'), shop_decisions: none('What staff decided about a shop’s words.', ['by_id']),
  // YuhAds (M5).
  ads: special('maker_id', 'Stopped at once and removed with their pictures (dropAds).'), ad_money: money('user_id', 'at'), ad_days: none('Totals of an ad.'), ad_shows: none('Made with a code of the ad’s own; gone the next day. An in-stream show keeps whose video it came in, for their share.', ['creator_id']), ad_reach: none('Counted with a code of the ad’s own, never an id.'), ad_done: none('Counted with a code of the ad’s own, never an id.'), ad_today: none('Which ad is the phrase of the day in a country today.'), ad_asks: del('asker_id', { others: ['answered_by'] }), ad_decisions: none('What staff decided about an ad.', ['by_id']),
  ad_choices: none('Where and when a business’s ads show, saved under a name; goes with the business.'), ad_chance_days: none('Totals of an area for a day, by one thing at a time; nothing about who.'),
  ad_campaigns: none('A business’s campaign; goes with the business.'), ad_sets: none('Part of a business’s campaign.'), ad_cards: none('Part of an ad.'), ad_pictures: none('Part of an ad; its picture goes with it.'), ad_place_days: none('Totals of an ad by place.'), ad_pair_days: none('Totals of an ad by its words.'), ad_answered: none('Marked with a code of the ad’s own, never an id, and never what was answered.'), ad_answers: none('Totals of a poll in an ad.'), ad_people: del('user_id'), ad_stops: none('A word or a product taken out of ads.', ['by_id', 'ended_by']), ad_holds: none('A business’s spending on ads stopped for safety; no person in it.'), ad_area_days: none('Totals of an area; no person, country or topic.'), ad_second: none('A business’s own choice about its daily amount.', ['ok_by', 'ask_by']),
  ad_leads: del('user_id'), ad_ask_lines: none('Goes with its conversation.', ['user_id']), ad_saved: del('user_id'), ad_earnings: money('creator_id', 'month'),
  ad_by_days: none('Totals of an ad for a day, by one thing at a time; nothing about who.'), ad_counted: none('A code made with the ad’s own key, so a return can be taken off; gone after 60 days. It names nobody.'),
  ad_changes: none('What a business changed on its ad, by the day; not who.'), ad_helps: none('Countries kept without an ad for a while; goes with the ad.'), ad_notes: none('A business’s own notes; go with the business.'), ad_reports: none('Totals of an ad as they were; go with the ad.'),
  // YuhCampaign (M5).
  campaigns: special('maker_id', 'The business keeps its briefs; the owner looks after them (leaveCampaigns).'), campaign_places: shared('user_id', { why: 'The business keeps that they took part; their words are emptied (leaveCampaigns).' }), campaign_videos: none('Goes with its video.'), campaign_video_ads: del('creator_id'), campaign_notes: shared('user_id', { why: 'The other side keeps the words.' }), campaign_decisions: none('What staff decided about a brief.', ['by_id']),
  // YuhInsights and YuhSurvey (M5).
  insight_keys: del('user_id', { notGiven: 'A secret that keeps visitors uncounted by name.' }), insight_visits: del('owner_id', { notGiven: 'Codes that name nobody; the totals are in YuhInsights.' }), insight_reports: del('maker_id'), insight_shares: del('user_id'), insight_trends: none('A business’s Trends; its payments are in pay_orders.'), insight_trend_rows: none('Totals; nobody’s name.'),
  talent_projects: special('maker_id', 'The business keeps its projects; the owner looks after them (leaveTalent).'), talent_answers: special('user_id', 'Their answers to projects are deleted; work that came from one stays in YuhWork (leaveTalent).'), talent_decisions: none('What staff decided about a project.', ['by_id']), survey_pictures: none('Pictures of what a business’s user test tries; they go with it.'),
  surveys: special('maker_id', 'The business keeps its surveys; the owner looks after them (leaveSurveys).'), survey_takes: special('user_id', 'Their answers are deleted; that a place was paid stays with the payment (leaveSurveys).', { others: ['by_id'] }), survey_decisions: none('What staff decided about a survey.', ['by_id']),
  gifts_given: money(['giver_id', 'recipient_id'], 'created_at'), gift_reviews: safety(['giver_id', 'recipient_id'], 'created_at', { others: ['reviewer_id'], notGiven: 'How YuhShi looks for misuse of YuhGifts.' }), giving_settings: del('user_id'),
  points_ledger: money('user_id', 'at'), points_payouts: money('user_id', 'requested_at'),

  // Safety
  reports: safety(['reporter_id', 'target_id'], 'created_at'), decisions: safety('target_id', 'decided_at', { others: ['reviewer_id', 'second_by', 'org_id', 'space_id'] }), space_violations: none('What YuhShi decided about a YuhSpace as a whole, not about one person.', ['reviewer_id', 'second_by', 'appeal_by', 'appeal_reviewer']), public_words: del('user_id', { others: ['decided_by'] }), appeals: safety('appellant_id', 'created_at', { others: ['reviewer_id'] }),
  cases: safety(['subject_user_id', 'filed_by'], 'created_at', { others: ['decided_by'], why: 'Each has its own delete date too.' }), name_holds: none('Names held by a rights case.'),

  // YuhSupport: the person's own cases go with them; a case also ends two years after it closes
  search_terms: none('The words of names and titles, for Search: they follow the name or video by themselves.'), search_waiting: none('Whose words changed, until Search has read them.'),
  call_backs: del(['user_id', 'with_id'], { notGiven: 'That you said you would call someone back, kept until a day after.' }),
  alarms: del('user_id'),
  call_rings: del('user_id', { notGiven: 'That a call rang, kept for a day; the calls themselves are in your data.' }),
  push_devices: del('user_id', { notGiven: 'Only where your alerts go; giving it out would let others send to your device.' }), push_news: none('Until when Keep ups were told.'),
  post_log: del('user_id'), post_since: none('Until when each kind of email was looked for.'), post_paused: none('Which email staff paused for safety.', ['staff_id']), post_stopped: none('Fingerprints of addresses that bounced; never the address.'),
  support_cases: del('user_id', { others: ['taken_by', 'with_ids', 'avoid'] }), support_messages: none('Goes with its case.', ['staff_id']), support_looks: none('Which case staff opened, and when.', ['staff_id']), support_notes: none('Goes with its case; given with it in Download my data.', ['staff_id']),
  support_events: none('The changes in a conversation; goes with its case, given with it in Download my data.', ['staff_id']), support_wants: none('Who waits for a helper, until one joins; goes with its case.', ['only_to', 'from_staff', 'prefer', 'offered_to']), support_helpers: del('staff_id', { notGiven: 'How a helper at YuhShi is reached at work: their work name, languages, teams and what they know.' }), support_known: none('Topics with a fault YuhShi knows about.', ['staff_id']), support_routes: none('Which team gets which area of YuhSupport.', ['staff_id']),

  // Feedback and wording
  feedback_items: del('user_id'), feedback_prompts: del('user_id'), feedback_ratings: del('user_id'), feedback_views: none('Which staff member opened what.', ['staff_id']),
  translation_ratings: del('user_id'), translation_urgent: none('Words waiting for a better translation.'),

  // YuhShi's own
  blog_posts: none('YuhShi’s own posts, by staff.', ['author_id', 'submitted_by', 'approved_by']), blog_helpful: none('Answers without a name.'), blog_letter_queue: none('Posts waiting for YuhLetter.'), blog_previews: none('Staff previews.', ['made_by']), blog_steps: none('Staff steps.', ['by_id']), blog_topics: none('Topics.', ['created_by']), blog_translations: none('Translations.'), blog_versions: none('Staff versions.', ['by_id']),
  letter_issues: none('YuhLetter’s issues; totals only.', ['made_by', 'submitted_by', 'approved_by']), connections: none('Partner connections.', ['updated_by']), connection_approvals: none('Partner connections.', ['requested_by', 'decided_by']),
  gifs_seen: none('GIFs checked, for everyone; the id is the partner’s GIF.', ['partner_id']), link_previews: none('Link pictures, for everyone.'),
  // YuhCheck (registers/yuhcheck.v1.json)
  check_links: none('What YuhCheck said about an address, by its fingerprint, for a day; never who asked.'), check_files: del('user_id'), check_site_reports: del('user_id'),
  check_sites: none('Sites YuhShi blocks or trusts; the ids are staff.', ['by_id', 'ask_by']), check_site_steps: none('What staff did about a site.', ['by_id']),
  sealed_vault: none('Sealed keys.'), schema_migrations: none('Which database changes ran.'),

  // Joined after M1 wrote this list (M, 2026-12-24): YuhDrop's recording, YuhStore, YuhWork, the Console's switches and payments desk.
  // YuhStore: the developer's own apps, and what each person has and lets an app use (M3's own wording, m3-leave-tables.patch).
  store_developers: del('user_id'), store_apps: special('owner_id', 'Switched off and emptied where someone has it; otherwise deleted.', { others: ['checked_by'], files: ['code_key', 'live'] }), store_pictures: { what: 'none', why: 'Goes with its app.', files: ['storage_key'] },
  store_installs: del('user_id'), store_saves: del('user_id'), store_reviews: del('user_id'), store_keys: del('user_id', { notGiven: SECRET }), store_calls: del('user_id', { notGiven: 'Counts an app’s requests for a day.' }), store_shown: del('by_id', { notGiven: 'Only which app is shown in a G-YuhGo, while it is.' }), store_shown_people: del('user_id', { notGiven: 'Only that you joined an app shown in a G-YuhGo, while it is.' }),
  basic_phones: del('user_id', { notGiven: 'The number is sealed and its phone code is only a hash; both are under Settings, Basic phone.' }), basic_daily: none('A sealed number without an account that asked for the phrase each day; STOP deletes it.'), basic_talks: none('Where a number is in the menu, gone after minutes.'), basic_choices: none('A hashed number’s language, and whether it said STOP.'), basic_sent: none('When a hashed number was texted or called, gone after two days.'), basic_reports: none('Goes with its safety case.'), basic_lines: none('YuhShi’s own numbers in each country.', ['by_id']),
  shop_translations: del('owner_id', { notGiven: 'Made by YuhShi from the person’s own words, which are given.' }),
  org_apps: none('Which apps a business chose for its team; no person.'), org_app_places: none('How many places a business paid for; no person.'),
  // YuhWork: the other person keeps the work, its messages and what was handed over.
  work_sellers: del('user_id'), work_services: special('owner_id', 'Emptied where someone has work from it; otherwise deleted.', { others: ['checked_by'] }), work_pictures: { what: 'none', why: 'Goes with its service.', files: ['storage_key'] },
  work_jobs: shared(['buyer_id', 'seller_id'], { why: 'The other person keeps the work.' }), work_stages: none('Goes with its work.'), work_notes: shared('user_id', { why: 'The other person keeps the messages.' }), work_deliveries: none('Goes with its work.'),
  shop_file_checks: none('What the virus check said about a stored file; the line goes when the file does.'),
  work_files: shared('owner_id', { files: ['storage_key'], why: 'What was handed over stays with the work; the rest is deleted.' }), work_looks: none('Which piece of work staff looked at.', ['staff_id']),
  fx_rates: none('Exchange rates.'), pay_looks: none('What staff did about a payment that needed a person.', ['by_id']),
  search_told: none('Public pages search engines were told about.'), status_now: none('Whether YuhShi works; nothing about people.'), status_past: none('When a part of YuhShi did not work.'), maintenance: none('When YuhShi was closed for maintenance.', ['by_id', 'ended_by']), safety_days: none('Totals of a day of reports, decisions and removals; never who.'), safety_days_done: none('Which days were counted.'), transparency_reports: none('The twice-yearly report; no person.', ['sent_by']), transparency_steps: none('What staff did with the report, as part of their work.', ['by_id']), maintenance_steps: none('What staff did with the maintenance switch, as part of their work.', ['by_id']), status_notes: none('What YuhShi wrote on its status page.', ['by_id']),
  pay_claims: money('user_id', 'opened_at'), pay_claim_looks: none('What staff did about a payment a bank asked back.', ['by_id']),
};

/** Never in a download, whatever the table: secrets, file addresses, and what someone else did or decided. */
export const NEVER_GIVEN = /(_hash|_seal|_sealed|_key|_keys)$|^(sealed|seal|secret|nonce|code_verifier|public_key|counter|print|signals|scanned_by|found|scan_attempts|rule|provider_ref|partner_ref|payment_ref|client_key|next_url|manage_key|copies|parts|hidden_for|kept_by|scanned|poll|weak_kept|a_weak_from|b_weak_from|totp_last_step|except_ids)$/;
export const isPersonColumn = (c: string) => /(^|_)(user|owner|author|creator|actor|sender|reporter|member|friend|viewer|giver|recipient|buyer|seller|host|starter|teacher|founder|filed|target|other|partner|asker|appellant|reviewer|blocker|blocked|staff)_id$|^(made|created|updated|approved|submitted|decided|hidden|requested|sent|opened|proposed|chosen|added|filed|culture_checked|first)_by$/.test(c);
