import type { ApiReq, ApiRes } from '../_lib/http.js';
// import เพื่อ side-effect: ลงทะเบียนตัวปล่อยชุดส่งงานเข้าคิว (setCallBatchDispatcher)
// วางที่ registry เพราะถูก import ทั้ง server ท้องถิ่นและ Vercel catch-all
import '../_lib/callBatchDispatcher.js';
import candidatesHandler from './candidates.js';
import employeesHandler from './employees.js';
import geocodeHandler from './geocode.js';
import healthHandler from './health.js';
import jobsHandler from './jobs.js';
import jobStaffHandler from './job-staff.js';
import jobAssignmentsHandler from './job-assignments.js';
import workCalendarHandler from './work-calendar.js';
import clientsHandler from './clients.js';
import candidateInterviewsHandler from './candidate-interviews.js';
import candidateWorkHistoryHandler from './candidate-work-history.js';
import trainingRecordsHandler from './training-records.js';
import appUsersHandler from './app-users.js';
import appUserNamesHandler from './app-user-names.js';
import appNavPreferencesHandler from './app-nav-preferences.js';
import rolePermissionsHandler from './role-permissions.js';
import auditLogsHandler from './audit-logs.js';
import loginHandler from './auth/login.js';
import devRoleHandler from './auth/dev-role.js';
import logoutHandler from './auth/logout.js';
import meHandler from './auth/me.js';
import registerHandler from './auth/register.js';
import forgotPasswordHandler from './auth/forgot-password.js';
import resetPasswordHandler from './auth/reset-password.js';
import changePasswordHandler from './auth/change-password.js';
import authConfigHandler from './auth/config.js';
import magicLinkHandler from './auth/magic-link.js';
import magicLinkVerifyHandler from './auth/magic-link-verify.js';
import azureAdStartHandler from './auth/azure-ad-start.js';
import azureAdCallbackHandler from './auth/azure-ad-callback.js';
import publicJobsHandler from './public/jobs.js';
import publicApplyHandler from './public/apply.js';
import publicApplyLinkHandler from './public/apply-link.js';
import publicChannelsHandler from './public/channels.js';
import publicClickHandler from './public/click.js';
import publicPrivacyRequestHandler from './public/privacy-request.js';
import publicSkillQuizHandler from './public/skill-quiz.js';
import publicApplicantDocumentsHandler from './public/applicant-documents.js';
import documentInvitationsHandler from './document-invitations.js';
import documentPacketsHandler from './document-packets.js';
import documentSettingsHandler from './document-settings.js';
import skillQuizHandler from './skill-quiz.js';
import jobPostActionsHandler from './job-post-actions.js';
import pdpaRequestsHandler from './pdpa-requests.js';
import publicClickStatsHandler from './public-click-stats.js';
import recruitChannelsHandler from './recruit-channels.js';
import recruitPostingsHandler from './recruit-postings.js';
import recruitReasonsHandler from './recruit-reasons.js';
import recruitPostingKindsHandler from './recruit-posting-kinds.js';
import followInsuranceTypesHandler from './follow-insurance-types.js';
import aiSettingsHandler from './ai-settings.js';
import erpInformDatesHandler from './erp-inform-dates.js';
import applicationTraceHandler from './application-trace.js';
import recruitJobTitlesHandler from './recruit-job-titles.js';
import recruitFunnelHandler from './recruit-funnel.js';
import jobApplicationsHandler from './job-applications.js';
import jobApplicationsImportHandler from './job-applications-import.js';
import applicationContactsHandler from './application-contacts.js';
import applicationAttendanceHandler from './application-attendance.js';
import recruitRmOverviewHandler from './recruit-rm-overview.js';
import recruitOverviewHandler from './recruit-overview.js';
import recruitStuckHandler from './recruit-stuck.js';
import soPostGroupsHandler from './so-post-groups.js';
import staffActivityHandler from './staff-activity.js';
import requestTimelineHandler from './request-timeline.js';
import execSummaryHandler from './exec-summary.js';
import soPostSummaryHandler from './so-post-summary.js';
import requestPipelineHandler from './request-pipeline.js';
import { soScrapingAiCallHandler, soScrapingLeadsHandler } from './so-scraping-integration.js';
import { irecruitSkillResultsHandler } from './irecruit-integration.js';
import phoneBoxWebhookHandler from './phone-box-webhook.js';
import irecruitDocumentsHandler from './irecruit-documents.js';
import scrapCandidatesHandler from './scrap-candidates.js';
import postImagesHandler from './post-images.js';
import publicPostImageHandler from './public/post-image.js';
import integrationKeysHandler from './integration-keys.js';
import followOldIdRepushHandler from './follow-oldid-repush.js';
import lumosStaleScriptCancelHandler from './lumos-stale-script-cancel.js';
import homeMoneyHandler from './home-money.js';
import applicationDispatchHandler from './application-dispatch.js';
import applicationCallChoiceHandler from './application-call-choice.js';
import interviewRestartHandler from './interview-restart.js';
import selectionProgressHandler from './selection-progress.js';
import aftercareHandler from './aftercare.js';
import applicationAutoMoveHandler from './application-auto-move.js';
import applicationAutoMoveStatusHandler from './application-auto-move-status.js';
import jobApplicationDocumentHandler from './job-application-document.js';
import shortLinksHandler from './short-links.js';
import shortLinksResolveHandler from './short-links-resolve.js';
import requestControlForecastHandler from './request-control-forecast.js';
import matchingListHandler from './matching-list.js';
import brandingHandler from './branding.js';
import matchPriorityWeightsHandler from './match-priority-weights.js';
import workStatusMasterHandler from './work-status-master.js';
import requestCancelReasonsHandler from './request-cancel-reasons.js';
import applicantNoCallHandler from './applicant-no-call.js';
import emergencyRequestsHandler from './emergency-requests.js';
import applyFormsHandler from './apply-forms.js';
import followHandler from './follow.js';
import followStaffContactsHandler from './follow-staff-contacts.js';
import followTopicsHandler from './follow-topics.js';
import irecruitReplaceSyncHandler from './irecruit-replace-sync.js';
import siamrajUnitRequestsHandler from './siamraj-unit-requests.js';
import siamrajUnitAssignmentsHandler from './siamraj-unit-assignments.js';
import siamrajUnitNotesHandler from './siamraj-unit-notes.js';
import siamrajUnitHistoryHandler from './siamraj-unit-history.js';
import siamrajUnitWorkStatusHandler from './siamraj-unit-work-status.js';
import siamrajOplImportHandler from './siamraj-opl-import.js';
import recruitRegistrationsHandler from './recruit-registrations.js';
import matchingSuggestionsHandler from './matching-suggestions.js';
import matchingParseBranchDemandHandler from './matching-parse-branch-demand.js';
import matchingParseBranchDemandJobHandler from './matching-parse-branch-demand-job.js';
import {
  lumosInterviewCandidatesHandler,
  lumosInterviewResultsHandler,
} from './lumos-interview.js';
import {
  lumosReminderContactsHandler,
  lumosReminderResultsHandler,
} from './lumos-reminder.js';
import lumosPositionsHandler from './lumos-positions.js';
import lumosDispatchHandler from './lumos-dispatch.js';
import matchingCandidateSpecHandler from './matching-candidate-spec.js';
import matchingIrecruitCandidatesHandler from './matching-irecruit-candidates.js';
import matchingRecruitLaneHandler from './matching-recruit-lane.js';
import matchingSelectionRecallHandler from './matching-selection-recall.js';
import matchingBoardCandidatesHandler from './matching-board-candidates.js';
import matchingBoardHandler from './matching-board.js';
import matchingProposalsHandler from './matching-proposals.js';
import matchingCandidateScreeningHandler from './matching-candidate-screening.js';
import lumosDispatchModeHandler from './lumos-dispatch-mode.js';
import callFollowupPolicyHandler from './call-followup-policy.js';
import aiAgePolicyHandler from './ai-age-policy.js';
import buLineIdsHandler from './bu-line-ids.js';
import aiChatHandler from './ai-chat.js';
import aiUnansweredHandler from './ai-unanswered.js';
import lumosCallFunnelHandler from './lumos-call-funnel.js';
import lumosCallBatchesHandler from './lumos-call-batches.js';
import matchingCallHoldsHandler from './matching-call-holds.js';
import matchingCandidateJobMatchesHandler from './matching-candidate-job-matches.js';
import matchingContactHistoryHandler from './matching-contact-history.js';
import notificationsHandler from './notifications.js';
import matchingFlowSummaryHandler from './matching-flow-summary.js';
import matchingJobPostingsHandler from './matching-job-postings.js';
import matchingWorkerStatusHandler from './matching-worker-status.js';
import homeKpisHandler from './home-kpis.js';
import dashboardTrendsHandler from './dashboard-trends.js';
import homeTodayHandler from './home-today.js';
import unitSectorHandler from './unit-sector.js';
import officeFloorHandler from './office-floor.js';
import homeOverviewHandler from './home-overview.js';
import teamOnlineHandler from './team-online.js';
import homeAiShareHandler from './home-ai-share.js';
import homeDrillHandler from './home-drill.js';
import homePresenceHandler from './home-presence.js';
import officeTeamHandler from './office-team.js';
import callScriptsHandler from './call-scripts.js';
import callSuppressionHandler from './call-suppression.js';
import jobPublicReleaseHandler from './job-public-release.js';
import jobReleaseSkipHandler from './job-release-skip.js';
import systemHealthHandler from './system-health.js';

export type ApiHandler = (req: ApiReq, res: ApiRes) => Promise<void>;

/** Single route table for local Node server and Vercel catch-all. */
export const apiRoutes: Record<string, ApiHandler> = {
  '/api/health': healthHandler as ApiHandler,
  '/api/candidates': candidatesHandler as ApiHandler,
  '/api/jobs': jobsHandler as ApiHandler,
  '/api/job-staff': jobStaffHandler as ApiHandler,
  '/api/job-assignments': jobAssignmentsHandler as ApiHandler,
  '/api/work-calendar': workCalendarHandler as ApiHandler,
  '/api/clients': clientsHandler as ApiHandler,
  '/api/candidate-interviews': candidateInterviewsHandler as ApiHandler,
  '/api/candidate-work-history': candidateWorkHistoryHandler as ApiHandler,
  '/api/training-records': trainingRecordsHandler as ApiHandler,
  '/api/app-users': appUsersHandler as ApiHandler,
  // ชื่อผู้ใช้ให้ช่องผู้รับผิดชอบ (11 ต.ค. 2569) — อ่านทุกคน ไม่มีอีเมล
  '/api/app-user-names': appUserNamesHandler as ApiHandler,
  // เมนูที่แอดมินจัดเอง (093) — GET ทุกคน · PUT เฉพาะ admin
  '/api/app-nav-preferences': appNavPreferencesHandler as ApiHandler,
  '/api/role-permissions': rolePermissionsHandler as ApiHandler,
  '/api/audit-logs': auditLogsHandler as ApiHandler,
  '/api/employees': employeesHandler as ApiHandler,
  '/api/geocode': geocodeHandler as ApiHandler,
  '/api/follow': followHandler as ApiHandler,
  '/api/follow-insurance-types': followInsuranceTypesHandler as ApiHandler,
  '/api/ai-settings': aiSettingsHandler as ApiHandler,
  '/api/erp-inform-dates': erpInformDatesHandler as ApiHandler,
  '/api/application-trace': applicationTraceHandler as ApiHandler,
  '/api/follow-staff-contacts': followStaffContactsHandler as ApiHandler,
  '/api/follow-topics': followTopicsHandler as ApiHandler,
  '/api/irecruit-replace-sync': irecruitReplaceSyncHandler as ApiHandler,
  '/api/siamraj/unit-requests': siamrajUnitRequestsHandler as ApiHandler,
  '/api/siamraj/unit-history': siamrajUnitHistoryHandler as ApiHandler,
  '/api/siamraj/unit-assignments': siamrajUnitAssignmentsHandler as ApiHandler,
  '/api/siamraj/unit-notes': siamrajUnitNotesHandler as ApiHandler,
  '/api/siamraj/unit-work-status': siamrajUnitWorkStatusHandler as ApiHandler,
  '/api/siamraj/opl-import': siamrajOplImportHandler as ApiHandler,
  // Lumos AI Recruit — Positions
  '/api/lumos/positions': lumosPositionsHandler as ApiHandler,
  // ส่งให้ Lumos โทรแบบคนเลือกเอง + อ่านผลการโทร (เรียกจากหน้า Matching ด้วย session ปกติ)
  '/api/lumos/dispatch': lumosDispatchHandler as ApiHandler,
  // AI Interview (Lumos ↔ SO)
  '/api/recruit-registrations': recruitRegistrationsHandler as ApiHandler,
  '/api/matching/suggestions': matchingSuggestionsHandler as ApiHandler,
  '/api/matching/parse-branch-demand': matchingParseBranchDemandHandler as ApiHandler,
  '/api/matching/parse-branch-demand-job': matchingParseBranchDemandJobHandler as ApiHandler,
  // AI Interview / Reminder (Lumos ↔ SO) — Lumos calls in with LUMOS_API_KEY
  '/api/lumos/interview/candidates': lumosInterviewCandidatesHandler as ApiHandler,
  '/api/lumos/interview/results': lumosInterviewResultsHandler as ApiHandler,
  '/api/lumos/reminder/contacts': lumosReminderContactsHandler as ApiHandler,
  '/api/lumos/reminder/results': lumosReminderResultsHandler as ApiHandler,
  '/api/matching/candidate-spec': matchingCandidateSpecHandler as ApiHandler,
  '/api/matching/irecruit-candidates': matchingIrecruitCandidatesHandler as ApiHandler,
  // เลนสรรหา — ค้นคนที่ยังไม่สมัครจาก 3 แหล่ง แล้วส่ง AI โทรทันที (R2b)
  '/api/matching/recruit-lane': matchingRecruitLaneHandler as ApiHandler,
  // เลนคัดสรร — ชวนคนที่เคยปฏิเสธงานอื่นกลับมา แล้วส่ง AI โทรทันที
  '/api/matching/selection-recall': matchingSelectionRecallHandler as ApiHandler,
  '/api/matching/board-candidates': matchingBoardCandidatesHandler as ApiHandler,
  '/api/matching/board': matchingBoardHandler as ApiHandler,
  '/api/matching/proposals': matchingProposalsHandler as ApiHandler,
  '/api/matching/candidate-screening': matchingCandidateScreeningHandler as ApiHandler,
  '/api/lumos/dispatch-mode': lumosDispatchModeHandler as ApiHandler,
  '/api/call-followup-policy': callFollowupPolicyHandler as ApiHandler,
  '/api/ai-age-policy': aiAgePolicyHandler as ApiHandler,
  '/api/bu-line-ids': buLineIdsHandler as ApiHandler,
  '/api/ai/chat': aiChatHandler as ApiHandler,
  '/api/ai/unanswered': aiUnansweredHandler as ApiHandler,
  '/api/lumos/call-funnel': lumosCallFunnelHandler as ApiHandler,
  '/api/lumos/call-batches': lumosCallBatchesHandler as ApiHandler,
  '/api/matching/call-holds': matchingCallHoldsHandler as ApiHandler,
  '/api/matching/candidate-job-matches': matchingCandidateJobMatchesHandler as ApiHandler,
  '/api/matching/contact-history': matchingContactHistoryHandler as ApiHandler,
  '/api/notifications': notificationsHandler as ApiHandler,
  '/api/matching/flow-summary': matchingFlowSummaryHandler as ApiHandler,
  '/api/matching/job-postings': matchingJobPostingsHandler as ApiHandler,
  '/api/matching/worker-status': matchingWorkerStatusHandler as ApiHandler,
  // ฉาก "ห้องทำงาน" บนหน้าแรก — ตัวนับ read-only (ไม่มีข้อมูลบุคคล)
  '/api/office-floor': officeFloorHandler as ApiHandler,
  '/api/home-overview': homeOverviewHandler as ApiHandler,
  '/api/team-online': teamOnlineHandler as ApiHandler,
  // หน้าหลัก "ระบบไปกี่ %" — AI โทร vs คนโทร (30 ก.ย. 2569 · ตัวนับ read-only ไม่มีข้อมูลบุคคล)
  '/api/home-ai-share': homeAiShareHandler as ApiHandler,
  '/api/home-drill': homeDrillHandler as ApiHandler,
  // ใครอยู่ในระบบ ท้ายหน้าหลัก (30 ก.ย. 2569 · ชื่อคนเฉพาะหัวหน้า/ผู้ดูแล)
  '/api/home-presence': homePresenceHandler as ApiHandler,
  '/api/office-team': officeTeamHandler as ApiHandler,
  // บทพูด AI แก้ได้จากหน้าตั้งค่า (27 ส.ค. 2569) — GET ทุก role · PUT/DELETE supervisor+
  '/api/call-scripts': callScriptsHandler as ApiHandler,
  // บัญชีห้ามโทร (1 ก.ย. 2569) — GET ดูได้ทุก role · DELETE (ปลดเบอร์) supervisor+
  '/api/call-suppression': callSuppressionHandler as ApiHandler,
  '/api/home-kpis': homeKpisHandler as ApiHandler,
  /** แท็บ Dashboard ของกล่องงาน + ติดตาม (อ่านอย่างเดียว · 28 ก.ย. 2569) */
  '/api/dashboard-trends': dashboardTrendsHandler as ApiHandler,
  '/api/home-today': homeTodayHandler as ApiHandler,
  '/api/unit-sector': unitSectorHandler as ApiHandler,
  // ปล่อย/ดึงลง ใบขอบนหน้าสาธารณะ (เจ้าของเคาะ 22 ส.ค. 2569 — ทุกใบต้องกดปล่อย)
  '/api/job-public-release': jobPublicReleaseHandler as ApiHandler,
  '/api/job-release-skip': jobReleaseSkipHandler as ApiHandler,
  '/api/branding': brandingHandler as ApiHandler,
  '/api/match-priority-weights': matchPriorityWeightsHandler as ApiHandler,
  '/api/work-status-master': workStatusMasterHandler as ApiHandler,
  '/api/request-cancel-reasons': requestCancelReasonsHandler as ApiHandler,
  '/api/applicant-no-call': applicantNoCallHandler as ApiHandler,
  '/api/emergency-requests': emergencyRequestsHandler as ApiHandler,
  '/api/apply-forms': applyFormsHandler as ApiHandler,
  '/api/public/jobs': publicJobsHandler as ApiHandler,
  '/api/public/apply': publicApplyHandler as ApiHandler,
  '/api/public/apply-link': publicApplyLinkHandler as ApiHandler,
  // ช่องทางหลักให้หน้าสมัครเลือก — ไม่ต้องล็อกอิน (28 ต.ค. 2569)
  '/api/public/channels': publicChannelsHandler as ApiHandler,
  // นับคลิกหน้าสาธารณะ — ไม่ต้องล็อกอิน · คืน 204 เสมอ (ดู public/click.ts)
  '/api/public/click': publicClickHandler as ApiHandler,
  // คำขอใช้สิทธิ์ PDPA — ผู้สมัครยื่นเอง (ไม่ต้องล็อกอิน · 18 ต.ค. 2569) · ฝั่งเจ้าหน้าที่ /api/pdpa-requests (admin)
  '/api/public/privacy-request': publicPrivacyRequestHandler as ApiHandler,
  // แบบทดสอบพนักงาน (12 พ.ย. 2569) — ลิงก์ละคนไม่ต้องล็อกอิน · หน้าเจ้าหน้าที่ใช้สิทธิ์ staff
  '/api/public/skill-quiz': publicSkillQuizHandler as ApiHandler,
  '/api/skill-quiz': skillQuizHandler as ApiHandler,
  // "ทำอะไรไปแล้ว" ของใบขอบนการ์ดโพสต์ประกาศ (13 พ.ย. 2569) — อ่านอย่างเดียว
  '/api/job-post-actions': jobPostActionsHandler as ApiHandler,
  '/api/pdpa-requests': pdpaRequestsHandler as ApiHandler,
  '/api/public-click-stats': publicClickStatsHandler as ApiHandler,
  '/api/recruit/channels': recruitChannelsHandler as ApiHandler,
  '/api/recruit/postings': recruitPostingsHandler as ApiHandler,
  '/api/recruit/reasons': recruitReasonsHandler as ApiHandler,
  '/api/recruit/posting-kinds': recruitPostingKindsHandler as ApiHandler,
  '/api/recruit/job-titles': recruitJobTitlesHandler as ApiHandler,
  '/api/recruit/funnel': recruitFunnelHandler as ApiHandler,
  '/api/job-applications': jobApplicationsHandler as ApiHandler,
  // นำเข้าผู้สมัครจาก Excel (1 ต.ค. 2569) — ไฟล์ตัวอย่าง + ตัวอย่างก่อนบันทึก + บันทึก
  '/api/job-applications-import': jobApplicationsImportHandler as ApiHandler,
  '/api/application-contacts': applicationContactsHandler as ApiHandler,
  '/api/application-attendance': applicationAttendanceHandler as ApiHandler,
  '/api/recruit-rm-overview': recruitRmOverviewHandler as ApiHandler,
  '/api/recruit-overview': recruitOverviewHandler as ApiHandler,
  '/api/recruit-stuck': recruitStuckHandler as ApiHandler,
  '/api/so-post-groups': soPostGroupsHandler as ApiHandler,
  '/api/staff-activity': staffActivityHandler as ApiHandler,
  // ใบขอทำอะไรไปแล้ว ไล่ตามวัน (แท็บ Scale ลง 20 พ.ย. 2569) — อ่านอย่างเดียว
  '/api/request-timeline': requestTimelineHandler as ApiHandler,
  // สรุปงานสรรหาทั้งเส้น เลขชุดเดียวกับแท็บ Scale ลง — ผู้ช่วย AI ใช้ตอบคำถามผู้บริหาร (20 พ.ย. 2569) · อ่านอย่างเดียว
  '/api/exec-summary': execSummaryHandler as ApiHandler,
  '/api/so-post-summary': soPostSummaryHandler as ApiHandler,
  '/api/request-pipeline': requestPipelineHandler as ApiHandler,
  '/api/integrations/so-scraping/leads': soScrapingLeadsHandler as ApiHandler,
  '/api/integrations/so-scraping/ai-call': soScrapingAiCallHandler as ApiHandler,
  '/api/integrations/irecruit/skill-results': irecruitSkillResultsHandler as ApiHandler,
  '/api/integrations/phone-box/status': phoneBoxWebhookHandler as ApiHandler,
  '/api/integrations/irecruit/applicant-documents': irecruitDocumentsHandler as ApiHandler,
  '/api/scrap-candidates': scrapCandidatesHandler as ApiHandler,
  '/api/post-images': postImagesHandler as ApiHandler,
  '/api/public/post-image': publicPostImageHandler as ApiHandler,
  '/api/integration-keys': integrationKeysHandler as ApiHandler,
  '/api/follow-oldid-repush': followOldIdRepushHandler as ApiHandler,
  '/api/lumos-stale-script-cancel': lumosStaleScriptCancelHandler as ApiHandler,
  '/api/home-money': homeMoneyHandler as ApiHandler,
  '/api/application-dispatch': applicationDispatchHandler as ApiHandler,
  // "ใครจะโทรหาคนนี้" — ปุ่มเก็บไปโทรเอง (claim+ล็อกเบอร์) / ส่ง AI โทร · กอง "เลือกวิธีโทร"
  '/api/application-call-choice': applicationCallChoiceHandler as ApiHandler,
  '/api/interview-restart': interviewRestartHandler as ApiHandler,
  // ขั้นในกระบวนการจ้าง "ชุดเดียว" — เส้นของคนที่ยังไม่มีใบสมัคร (คนจาก match)
  '/api/selection-progress': selectionProgressHandler as ApiHandler,
  // "ดูแลหลังเริ่มงาน" — คนที่ตามครบแล้วและเข้าช่วงดูแล (Phase 7)
  '/api/aftercare': aftercareHandler as ApiHandler,
  '/api/application-auto-move': applicationAutoMoveHandler as ApiHandler,
  // สถานะ/ผลรอบล่าสุดของตัวตั้งเวลา — อ่านอย่างเดียว ไม่ย้ายจริง
  '/api/application-auto-move-status': applicationAutoMoveStatusHandler as ApiHandler,
  // สถานะระบบ (ยามเฝ้า) — ไฟ 4 ดวง + สวิตช์ + ของค้าง · admin เท่านั้น
  '/api/system-health': systemHealthHandler as ApiHandler,
  '/api/job-application-document': jobApplicationDocumentHandler as ApiHandler,
  // ส่งเอกสารผ่าน LINE (22 พ.ย. 2569) — ปุ่มส่งเอกสาร · แท็บเอกสาร · ตั้งค่า · หน้าของผู้สมัคร (ไม่ต้องล็อกอิน)
  '/api/document-invitations': documentInvitationsHandler as ApiHandler,
  '/api/document-packets': documentPacketsHandler as ApiHandler,
  '/api/document-settings': documentSettingsHandler as ApiHandler,
  '/api/public/applicant-documents': publicApplicantDocumentsHandler as ApiHandler,
  '/api/short-links': shortLinksHandler as ApiHandler,
  '/api/short-links/resolve': shortLinksResolveHandler as ApiHandler,
  '/api/request-control/demand-forecast': requestControlForecastHandler as ApiHandler,
  '/api/matching/list': matchingListHandler as ApiHandler,
  '/api/auth/login': loginHandler as ApiHandler,
  '/api/auth/dev-role': devRoleHandler as ApiHandler,
  '/api/auth/logout': logoutHandler as ApiHandler,
  '/api/auth/me': meHandler as ApiHandler,
  '/api/auth/register': registerHandler as ApiHandler,
  '/api/auth/forgot-password': forgotPasswordHandler as ApiHandler,
  '/api/auth/reset-password': resetPasswordHandler as ApiHandler,
  '/api/auth/change-password': changePasswordHandler as ApiHandler,
  '/api/auth/config': authConfigHandler as ApiHandler,
  '/api/auth/magic-link': magicLinkHandler as ApiHandler,
  '/api/auth/magic-link-verify': magicLinkVerifyHandler as ApiHandler,
  '/api/auth/azure-ad/start': azureAdStartHandler as ApiHandler,
  '/api/auth/azure-ad/callback': azureAdCallbackHandler as ApiHandler,
  /** NextAuth-compatible path — ใช้ได้ถ้า Azure Portal ลงทะเบียน path นี้แทน */
  '/api/auth/callback/azure-ad': azureAdCallbackHandler as ApiHandler,
};
