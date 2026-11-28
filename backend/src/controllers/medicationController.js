const mongoose = require('mongoose');

const Medication = require('../models/Medication');
const MedicationSchedule = require('../models/MedicationSchedule');
const Reminder = require('../models/Reminder');

const {
  createMedicationSchema,
  updateMedicationSchema
} = require('../schemas/medication_schemas');


// CREATE MEDICATION
const createMedication = async (req, res) => {
  try {
    // Identify the authenticated user
    const userId = req.user?._id;

    if (!userId) {
      return res.status(401).json({
        status: 'error',
        message: 'Authentication required'
      });
    }

    // Validate submitted information
    const { error, value } = createMedicationSchema.validate(
      req.body,
      { abortEarly: false }
    );

    if (error) {
      return res.status(400).json({
        status: 'error',
        message: 'Medication validation failed',
        errors: error.details.map(detail => detail.message)
      });
    }

    // Save medication with the authenticated user's ID
    const medication = await Medication.create({
      ...value,
      userId
    });

    return res.status(201).json({
      status: 'success',
      message: 'Medication created successfully',
      data: { medication }
    });

  } catch (error) {
    console.error('Create medication error:', error.message);

    return res.status(500).json({
      status: 'error',
      message: 'Unable to create medication'
    });
  }
};


// GET ALL MEDICATIONS BELONGING TO THE USER
const getMedications = async (req, res) => {
  try {
    const userId = req.user?._id;

    if (!userId) {
      return res.status(401).json({
        status: 'error',
        message: 'Authentication required'
      });
    }

    const medications = await Medication.find({ userId, deletedAt: null })
      .sort({ createdAt: -1 });

    return res.status(200).json({
      status: 'success',
      results: medications.length,
      data: { medications }
    });

  } catch (error) {
    console.error('Get medications error:', error.message);

    return res.status(500).json({
      status: 'error',
      message: 'Unable to retrieve medications'
    });
  }
};


// GET ONE MEDICATION
const getMedicationById = async (req, res) => {
  try {
    const userId = req.user?._id;
    const { medicationId } = req.params;

    if (!userId) {
      return res.status(401).json({
        status: 'error',
        message: 'Authentication required'
      });
    }

    if (!mongoose.isValidObjectId(medicationId)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid medication ID'
      });
    }

    // Find medication belonging to this user
    const medication = await Medication.findOne({
      _id: medicationId,
      userId,
      deletedAt: null
    });

    if (!medication) {
      return res.status(404).json({
        status: 'error',
        message: 'Medication not found'
      });
    }

    return res.status(200).json({
      status: 'success',
      data: { medication }
    });

  } catch (error) {
    console.error('Get medication error:', error.message);

    return res.status(500).json({
      status: 'error',
      message: 'Unable to retrieve medication'
    });
  }
};


// UPDATE MEDICATION
const updateMedication = async (req, res) => {
  try {
    const userId = req.user?._id;
    const { medicationId } = req.params;

    if (!userId) {
      return res.status(401).json({
        status: 'error',
        message: 'Authentication required'
      });
    }

    if (!mongoose.isValidObjectId(medicationId)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid medication ID'
      });
    }

    // Validate submitted changes
    const { error, value } = updateMedicationSchema.validate(
      req.body,
      { abortEarly: false }
    );

    if (error) {
      return res.status(400).json({
        status: 'error',
        message: 'Medication update validation failed',
        errors: error.details.map(detail => detail.message)
      });
    }

    // Update only a medication belonging to this user
    const medication = await Medication.findOneAndUpdate(
      { _id: medicationId, userId, deletedAt: null },
      { $set: value },
      {
        returnDocument: 'after',
        runValidators: true
     }
    );

    if (!medication) {
      return res.status(404).json({
        status: 'error',
        message: 'Medication not found'
      });
    }

    return res.status(200).json({
      status: 'success',
      message: 'Medication updated successfully',
      data: { medication }
    });

  } catch (error) {
    console.error('Update medication error:', error.message);

    return res.status(500).json({
      status: 'error',
      message: 'Unable to update medication'
    });
  }
};

const deleteMedication = async (req, res) => {
  try {
    // Identify the authenticated user (same pattern as the other handlers)
    const userId = req.user?._id;

    // The medication id comes from the URL: DELETE /api/medications/:medicationId
    const { medicationId } = req.params;

    if (!userId) {
      return res.status(401).json({
        status: 'error',
        message: 'Authentication required'
      });
    }

    // Reject ids that are not shaped like a MongoDB id, before touching the database
    if (!mongoose.isValidObjectId(medicationId)) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid medication ID'
      });
    }

    // Find the medication, but only if it:
    //   1. has this id,
    //   2. belongs to the logged-in user (nobody can delete someone else's),
    //   3. is not already deleted (so deleting twice gives a clean 404).
    const medication = await Medication.findOne({
      _id: medicationId,
      userId,
      deletedAt: null
    });

    // Not found, someone else's, or already deleted: all give the same answer.
    // Using one answer for all three avoids revealing which ids exist.
    if (!medication) {
      return res.status(404).json({
        status: 'error',
        message: 'Medication not found'
      });
    }

    // Take ONE timestamp and reuse it, so the medication and all of its
    // schedules show exactly the same deletion time.
    const deletedAt = new Date();

    // STEP 1: hide the medication itself.
    // We do this first so the medication disappears from the user's
    // list immediately, even if a later step has a problem.
    medication.deletedAt = deletedAt;
    await medication.save();

    // STEP 2: collect the ids of this medication's live (not deleted) schedules.
    // distinct('_id', filter) returns just the matching ids as a plain list.
    const scheduleIds = await MedicationSchedule.distinct('_id', {
      medicationId: medication._id,
      deletedAt: null
    });

    // If the medication has no schedules, there is nothing more to switch off.
    if (scheduleIds.length > 0) {
      // STEP 3: soft-delete all those schedules in one database call.
      // We set the same three fields your deleteMedicationSchedule sets,
      // so a schedule deleted this way looks exactly like one deleted by hand.
      await MedicationSchedule.updateMany(
        { _id: { $in: scheduleIds } },
        {
          $set: {
            status: 'inactive',
            remindersEnabled: false,
            deletedAt
          }
        }
      );

      // STEP 4: cancel reminders that have not been sent yet.
      // Without this, the reminder job could still try to notify the user
      // about a medication they deleted. Reminders that were already
      // 'sent' or 'failed' stay as they are, because they are history.
      await Reminder.updateMany(
        {
          scheduleId: { $in: scheduleIds },
          notificationStatus: 'pending'
        },
        {
          $set: { notificationStatus: 'cancelled' }
        }
      );
    }

    // 200 means OK. There is no data to return, so we send a message only.
    return res.status(200).json({
      status: 'success',
      message: 'Medication deleted successfully'
    });

  } catch (error) {
    console.error('Delete medication error:', error.message);

    return res.status(500).json({
      status: 'error',
      message: 'Unable to delete medication'
    });
  }
};


// EXPORT CONTROLLER FUNCTIONS
module.exports = {
  createMedication,
  getMedications,
  getMedicationById,
  updateMedication,
  deleteMedication
};