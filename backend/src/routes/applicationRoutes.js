const express = require('express');
const authenticate = require('../middleware/authenticate');
const { create, list, stats, priorities, actions, calendar, getOne, update, remove } = require('../controllers/applicationController');

const router = express.Router();

// Every application endpoint requires a valid JWT.
router.use(authenticate);

router.post('/', create);
router.get('/', list);
// Static paths are registered before '/:id' so e.g. "stats" is never treated as an id.
router.get('/stats', stats);
router.get('/priorities', priorities);
router.get('/actions', actions);
router.get('/calendar', calendar);
router.get('/:id', getOne);
router.patch('/:id', update);
router.delete('/:id', remove);

module.exports = router;
