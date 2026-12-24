/** The app screens of build session M4 (YuhLearn and YuhExplore). Only session M4 writes here (claude/build-split-m1-m5.md); the shared file reads it by itself. Load each screen with `lazy`, like Shell's. */
import { lazy } from 'react';
import type { LaneScreens } from './index';

const LessonPage = lazy(() => import('../screens/Learn').then((m) => ({ default: m.LessonPage })));
const CoursePage = lazy(() => import('../screens/Learn').then((m) => ({ default: m.CoursePage })));
const LessonEdit = lazy(() => import('../screens/LearnEdit').then((m) => ({ default: m.LessonEdit })));
const CourseEdit = lazy(() => import('../screens/LearnEdit').then((m) => ({ default: m.CourseEdit })));
const ExploreHome = lazy(() => import('../screens/Explore').then((m) => ({ default: m.ExploreHome })));
const ExperiencePage = lazy(() => import('../screens/Explore').then((m) => ({ default: m.ExperiencePage })));
const ExperienceEdit = lazy(() => import('../screens/ExploreEdit').then((m) => ({ default: m.ExperienceEdit })));
const InviteFriends = lazy(() => import('../screens/Invite').then((m) => ({ default: m.InviteFriends })));
const GroupYuhshi = lazy(() => import('../screens/GroupYuhshi').then((m) => ({ default: m.GroupYuhshi })));
const SpinWorld = lazy(() => import('../screens/WorldGames').then((m) => ({ default: m.SpinWorld })));
const WorldQuiz = lazy(() => import('../screens/WorldGames').then((m) => ({ default: m.WorldQuiz })));
const YuhshiDay = lazy(() => import('../screens/Day').then((m) => ({ default: m.YuhshiDay })));
const Duets = lazy(() => import('../screens/Duets').then((m) => ({ default: m.Duets })));

export const m4: LaneScreens = {
  'learn.lesson': { title: 'video.kind.lessons', show: (nav) => <LessonPage nav={nav} /> },
  'learn.lesson-edit': { title: 'learn.editTitle', show: (nav) => <LessonEdit nav={nav} /> },
  'learn.course': { title: 'learn.course', show: (nav) => <CoursePage nav={nav} /> },
  'learn.course-edit': { title: 'learn.courseEditTitle', show: (nav) => <CourseEdit nav={nav} /> },
  'profile.invite': { title: 'invite.title', show: (nav) => <InviteFriends nav={nav} /> },
  'world.group': { title: 'round.title', show: (nav) => <GroupYuhshi nav={nav} /> },
  'world.spin': { title: 'spin.title', show: (nav) => <SpinWorld nav={nav} /> },
  'world.quiz': { title: 'quiz.title', show: (nav) => <WorldQuiz nav={nav} /> },
  'day.home': { title: 'day.title', show: (nav) => <YuhshiDay nav={nav} /> },
  'discover.duets': { title: 'duet.title', show: (nav) => <Duets nav={nav} /> },
  'explore.home': { title: 'explore.title', show: (nav) => <ExploreHome nav={nav} /> },
  'explore.experience': { title: 'explore.page', show: (nav) => <ExperiencePage nav={nav} /> },
  'explore.edit': { title: 'explore.formEdit', show: (nav) => <ExperienceEdit nav={nav} /> },
};
