const schedule = require('node-schedule');
const backupController = require('../controllers/backupController');
const { getDb } = require('../../database/db');

let currentScheduledJob = null;

function scheduleBackup() {
  try {
    if (currentScheduledJob) {
      currentScheduledJob.cancel();
      currentScheduledJob = null;
    }

    const db = getDb();
    const freqRow = db.prepare("SELECT value FROM settings WHERE key = 'backup_frequency'").get();
    const frequency = freqRow?.value || 'daily';

    if (frequency === 'disabled') {
      console.log('Backup service: Automatic backup is disabled in settings.');
      return;
    }

    // Daily at midnight ('0 0 * * *'), Weekly on Sundays at midnight ('0 0 * * 0')
    const cronExpr = frequency === 'weekly' ? '0 0 * * 0' : '0 0 * * *';

    currentScheduledJob = schedule.scheduleJob(cronExpr, async () => {
      console.log('Executing scheduled database backup...');
      try {
        const result = await backupController.create({ type: 'auto' });
        console.log('Scheduled backup completed successfully:', result.fileName);
      } catch (err) {
        console.error('Scheduled backup failed:', err);
      }
    });

    console.log(`Backup service scheduled (${frequency}) with cron: ${cronExpr}`);
  } catch (err) {
    console.warn('Backup scheduling warning:', err.message);
  }
}

module.exports = { scheduleBackup };
