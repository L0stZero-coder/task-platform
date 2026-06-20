import { Router } from 'express';
import { addEventClient } from '../utils/events.js';

const router = Router();

router.get('/', (req, res) => addEventClient(req, res));

export default router;
