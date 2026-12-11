import { FileStorage, RunnerJobState, VideoFileStream } from '@peertube/peertube-models'
import { logger, loggerTagsFactory } from '@server/helpers/logger.js'
import { proxifyHLS, proxifyWebVideoFile } from '@server/lib/object-storage/index.js'
import { getRunnerAudioFile } from '@server/lib/runners/runner-audio-cache.js'
import { VideoPathManager } from '@server/lib/video-path-manager.js'
import { getStudioTaskFilePath } from '@server/lib/video-studio.js'
import { apiRateLimiter, asyncMiddleware } from '@server/middlewares/index.js'
import { jobOfRunnerGetValidatorFactory } from '@server/middlewares/validators/runners/index.js'
import {
  runnerJobGetVideoStudioTaskFileValidator,
  runnerJobGetVideoTranscodingFileValidator
} from '@server/middlewares/validators/runners/job-files.js'
import { MVideoFileStreamingPlaylistVideo, MVideoFileVideo, MVideoFull } from '@server/types/models/index.js'
import express from 'express'

const lTags = loggerTagsFactory('api', 'runner')

const runnerJobFilesRouter = express.Router()

runnerJobFilesRouter.post(
  '/jobs/:jobUUID/files/videos/:videoId/max-quality/audio',
  apiRateLimiter,
  asyncMiddleware(jobOfRunnerGetValidatorFactory([ RunnerJobState.PROCESSING ])),
  asyncMiddleware(runnerJobGetVideoTranscodingFileValidator),
  asyncMiddleware(getMaxQualityAudioFile)
)

runnerJobFilesRouter.post(
  '/jobs/:jobUUID/files/videos/:videoId/max-quality',
  apiRateLimiter,
  asyncMiddleware(jobOfRunnerGetValidatorFactory([ RunnerJobState.PROCESSING ])),
  asyncMiddleware(runnerJobGetVideoTranscodingFileValidator),
  asyncMiddleware(getMaxQualityVideoFile)
)

runnerJobFilesRouter.post(
  [ '/jobs/:jobUUID/files/videos/:videoId/thumbnails/max-quality', '/jobs/:jobUUID/files/videos/:videoId/previews/max-quality' ],
  apiRateLimiter,
  asyncMiddleware(jobOfRunnerGetValidatorFactory([ RunnerJobState.PROCESSING ])),
  asyncMiddleware(runnerJobGetVideoTranscodingFileValidator),
  getMaxQualityVideoThumbnail
)

runnerJobFilesRouter.post(
  '/jobs/:jobUUID/files/videos/:videoId/studio/task-files/:filename',
  apiRateLimiter,
  asyncMiddleware(jobOfRunnerGetValidatorFactory([ RunnerJobState.PROCESSING ])),
  asyncMiddleware(runnerJobGetVideoTranscodingFileValidator),
  runnerJobGetVideoStudioTaskFileValidator,
  getVideoStudioTaskFile
)

// ---------------------------------------------------------------------------

export {
  runnerJobFilesRouter
}

// ---------------------------------------------------------------------------

async function getMaxQualityAudioFile (req: express.Request, res: express.Response) {
  const runnerJob = res.locals.runnerJob
  const runner = runnerJob.Runner
  const video = res.locals.videoFull

  logger.info(
    'Get max quality separated audio file of video %s of job %s for runner %s',
    video.uuid,
    runnerJob.uuid,
    runner.name,
    lTags(runner.name, runnerJob.id, runnerJob.type)
  )

  // getMaxQualityFile(AUDIO) also matches video files that contain an audio track, so use the model helper that only returns a real separated audio file
  const { videoFile, separatedAudioFile } = video.getMaxQualityAudioAndVideoFiles()
  if (separatedAudioFile) return serveVideoFile({ video, file: separatedAudioFile, req, res })

  // Only a file with both streams needs extraction: an audio-only file is already what the runner wants
  if (videoFile?.hasAudio() && videoFile.hasVideo()) {
    // Audio-only copy extracted in background; falls back to the full video if it is not ready in time
    const audioPath = await getRunnerAudioFile(video, videoFile)
    if (audioPath) return res.sendFile(audioPath)
  }

  return serveVideoFile({ video, file: videoFile, req, res })
}

async function getMaxQualityVideoFile (req: express.Request, res: express.Response) {
  const runnerJob = res.locals.runnerJob
  const runner = runnerJob.Runner
  const video = res.locals.videoFull

  logger.info(
    'Get max quality file of video %s of job %s for runner %s',
    video.uuid,
    runnerJob.uuid,
    runner.name,
    lTags(runner.name, runnerJob.id, runnerJob.type)
  )

  const file = video.getMaxQualityFile(VideoFileStream.VIDEO) || video.getMaxQualityFile(VideoFileStream.AUDIO)

  return serveVideoFile({ video, file, req, res })
}

async function serveVideoFile (options: {
  video: MVideoFull
  file: MVideoFileVideo | MVideoFileStreamingPlaylistVideo
  req: express.Request
  res: express.Response
}) {
  const { video, file, req, res } = options

  if (file.storage === FileStorage.OBJECT_STORAGE) {
    if (file.isHLS()) {
      return proxifyHLS({
        req,
        res,
        filename: file.filename,
        reinjectVideoFileToken: false,
        video
      })
    }

    // Web video
    return proxifyWebVideoFile({
      req,
      res,
      filename: file.filename
    })
  }

  return VideoPathManager.Instance.makeAvailableVideoFile(file, videoPath => {
    return res.sendFile(videoPath)
  })
}

// ---------------------------------------------------------------------------

function getMaxQualityVideoThumbnail (req: express.Request, res: express.Response) {
  const runnerJob = res.locals.runnerJob
  const runner = runnerJob.Runner
  const video = res.locals.videoFull

  logger.info(
    'Get max quality preview file of video %s of job %s for runner %s',
    video.uuid,
    runnerJob.uuid,
    runner.name,
    lTags(runner.name, runnerJob.id, runnerJob.type)
  )

  const file = video.getBestThumbnail('16:9')

  return res.sendFile(file.getFSPath())
}

function getVideoStudioTaskFile (req: express.Request, res: express.Response) {
  const runnerJob = res.locals.runnerJob
  const runner = runnerJob.Runner
  const video = res.locals.videoFull
  const filename = req.params.filename

  logger.info(
    'Get video studio task file %s of video %s of job %s for runner %s',
    filename,
    video.uuid,
    runnerJob.uuid,
    runner.name,
    lTags(runner.name, runnerJob.id, runnerJob.type)
  )

  return res.sendFile(getStudioTaskFilePath(filename))
}
