import { Router } from 'express'
import { HowIBuildError, getHowIBuild, setHowIBuild } from '../lib/howIBuild.js'

// "How I build": the shop's defaults (lib/howIBuild.ts), which every new part starts from. A thin
// REST adapter; a bad body answers 400 with the reason in plain words.
const router: Router = Router()

// GET /api/how-i-build: the whole of it, the defaults when none are saved.
router.get('/', (_req, res) => {
  res.json(getHowIBuild())
})

// PUT /api/how-i-build with a full or partial set: what is sent is merged into what is there, and
// the saved whole comes back.
router.put('/', (req, res) => {
  try {
    res.json(setHowIBuild(req.body))
  } catch (e) {
    if (e instanceof HowIBuildError) {
      res.status(e.status).json({ error: e.message })
      return
    }
    throw e
  }
})

export default router
