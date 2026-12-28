const service =
  require('./campaigns.service');

const campaignAdvisorAgent =
  require('../../agents/campaign-advisor/campaign-advisor.agent');

function getStatusCode(
  error
) {

  switch (error.message) {

    case 'Explicit publication required': return 409;
    case 'Invalid campaign status': return 400;
    case 'Unauthorized':
    case 'Entity is not approved to fundraise yet':
      return 403;

    case 'Campaign not found':
      return 404;

    case 'Invalid campaign amounts':
    case 'Invalid campaign date':
    case 'Invalid campaign end date':
    case 'Invalid campaign date order':
    case 'Invalid campaign lifecycle':
    case 'Invalid campaign slug':
    case 'Slug is required':
    case 'Entity ID is required':
    case 'No fields supplied':
    case 'Campaign title is required to publish':
    case 'Campaign slug is required to publish':
    case 'A hero image or video is required to publish':
    case 'A fundraising goal is required to publish':
    case 'End date must be on or after the start date to publish':
    case 'Cannot change slug after publishing':
    case 'Invalid campaign category':
    case 'Invalid campaign translations':
    case 'English title is required to publish the English version':
    // Raised by syncAmbassadors when a Builder draft carries an
    // ambassador personal link that fails canonical validation.
    case 'Slug too short':
      return 400;

    case 'Campaign slug already exists':
    case 'Slug taken':
    case 'Organization registration is incomplete':
      return 409;

    case 'Campaign is locked':
      return 423;

    default:
      return 500;

  }

}

function getErrorMessage(
  error
) {

  switch (error.message) {

    case 'Invalid campaign amounts':
      return 'יש לבדוק את יעד הגיוס וסכומי התרומה המוצעים';
    case 'Invalid campaign date order':
      return 'תאריך הסיום אינו יכול להיות מוקדם מתאריך ההתחלה';
    case 'Invalid campaign date':
    case 'Invalid campaign end date':
    case 'Invalid campaign lifecycle':
      return 'תאריכי הקמפיין או סוג התקופה אינם תקינים';
    case 'Invalid campaign slug':
      return 'Invalid campaign slug: use 3-70 letters, numbers and single hyphens.';
    case 'Explicit publication required': return 'יש לשמור את הטיוטה ולפרסם אותה בפעולה נפרדת לאחר אישור הארגון';
    case 'Invalid campaign status': return 'מצב קמפיין לא תקין';
    case 'Unauthorized':
      return 'אין לך הרשאה לבצע פעולה זו';

    case 'Entity is not approved to fundraise yet':
      return 'העמותה ממתינה לאישור ועדיין לא ניתן לפרסם קמפיינים או לגייס כספים';

    case 'Campaign not found':
      return 'הקמפיין לא נמצא';

    case 'Slug is required':
      return 'יש להזין כתובת קמפיין';

    case 'Entity ID is required':
      return 'יש לבחור עמותה';

    case 'Organization registration is incomplete':
      return 'יש להשלים את רישום הארגון ולשלוח אותו לבדיקה לפני יצירת קמפיין';

    case 'No fields supplied':
      return 'לא נשלחו נתונים לעדכון';

    case 'Campaign slug already exists':
      return 'כתובת הקמפיין כבר קיימת';

    case 'Slug taken':
      return 'הכתובת האישית הזו כבר תפוסה בקמפיין — בחרו כתובת אחרת';

    case 'Slug too short':
      return 'הכתובת האישית קצרה מדי';

    case 'Campaign is locked':
      return 'הקמפיין נעול על ידי מנהל הפלטפורמה';

    case 'Campaign title is required to publish':
      return 'לא ניתן לפרסם קמפיין בלי שם';

    case 'Campaign slug is required to publish':
      return 'לא ניתן לפרסם קמפיין בלי כתובת';

    case 'A hero image or video is required to publish':
      return 'לא ניתן לפרסם קמפיין בלי תמונה או וידאו ראשי';

    case 'A fundraising goal is required to publish':
      return 'לא ניתן לפרסם קמפיין בלי יעד גיוס';

    case 'End date must be on or after the start date to publish':
      return 'תאריך הסיום חייב להיות אחרי תאריך ההתחלה';

    case 'Cannot change slug after publishing':
      return 'לא ניתן לשנות את כתובת הקמפיין לאחר שפורסם — הכתובת כבר משותפת';

    case 'Invalid campaign category':
      return 'יש לבחור קטגוריה מהרשימה הקיימת';

    case 'Invalid campaign translations':
      return 'נתוני התרגום של הקמפיין אינם תקינים';

    case 'English title is required to publish the English version':
      return 'לא ניתן לפרסם את הגרסה האנגלית בלי שם קמפיין באנגלית';

    default:
      return 'אירעה שגיאה בלתי צפויה';

  }

}

exports.createCampaign =
  async (req, res) => {

    try {

      const campaign =
        await service.createCampaign({

          userId:
            req.user.id,

          data:
            req.body

        });

      res.json(
        campaign
      );

    } catch (err) {

      console.error(err);

      res
        .status(
          getStatusCode(err)
        )
        .json({

          error:
            getErrorMessage(err)

        });

    }

  };

exports.getMyCampaigns =
  async (req, res) => {

    try {

      const campaigns =
        await service.getMyCampaigns(

          req.user.id,
          req.query.entityId

        );

      res.json({

        campaigns

      });

    } catch (err) {

      console.error(err);

      res
        .status(
          getStatusCode(err)
        )
        .json({

          error:
            getErrorMessage(err)

        });

    }

  };

exports.getCampaignById =
  async (req, res) => {

    try {

      const campaign =
        await service.getCampaignById({
          includeDisplayManager: req.query?.displayManager === '1',

          userId:
            req.user.id,

          campaignId:
            req.params.id

        });

      if (req.query?.displayManager === '1') res.set('Cache-Control','private, no-store');
      res.json(
        campaign
      );

    } catch (err) {

      console.error(err);

      res
        .status(
          getStatusCode(err)
        )
        .json({

          error:
            getErrorMessage(err)

        });

    }

  };

exports.updateStudioDesign = async (req, res) => {
  try {
    res.json(await service.updateStudioDesign({ userId: req.user.id, campaignId: req.params.id, data: req.body }));
  } catch (error) {
    if (!error.status) console.error(error);
    res.status(error.status || 500).json({
      error: error.status ? error.message : 'Campaign design update failed',
      ...(error.conflicts ? { conflicts: error.conflicts } : {}),
    });
  }
};

exports.updateCampaign =
  async (req, res) => {

    try {

      const campaign =
        await service.updateCampaign({

          userId:
            req.user.id,

          campaignId:
            req.params.id,

          data:
            req.body

        });

      res.json(
        campaign
      );

    } catch (err) {

      console.error(err);

      res
        .status(
          err.status || getStatusCode(err)
        )
        .json({

          error:
            getErrorMessage(err)

        });

    }

  };

exports.getCampaignBySlug =
  async (req, res) => {

    try {

      const campaign =
        await service.getCampaignBySlug({

          userId:
            req.user.id,

          slug:
            req.params.slug

        });

      if (!campaign) {
        return res
          .status(404)
          .json({ error: 'הקמפיין לא נמצא' });
      }

      res.json(campaign);

    } catch (err) {

      console.error(err);

      res
        .status(500)
        .json({ error: 'אירעה שגיאה בלתי צפויה' });

    }

  };

exports.getCampaignBySlugPublic = async (req, res) => {
  try {
    const campaign = await service.getCampaignBySlugPublic(req.params.slug);
    if (!campaign) return res.status(404).json({ error: 'הקמפיין לא נמצא' });
    res.json(campaign);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'אירעה שגיאה בלתי צפויה' });
  }
};

exports.discoverCampaigns = async (req, res) => {
  try {
    const page = parseInt(req.query.page || '0', 10);
    const limit = parseInt(req.query.limit || '12', 10);
    const { search, category, sortBy } = req.query;
    const result = await service.discoverCampaigns({ search, category, sortBy, page, limit });
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'אירעה שגיאה בלתי צפויה' });
  }
};

exports.checkSlugAvailable =
  async (req, res) => {

    try {

      const {
        slug,
        excludeId
      } = req.query;

      if (!slug || slug.trim().length < 3) {
        return res
          .status(400)
          .json({ error: 'slug קצר מדי' });
      }

      const available =
        await service.checkSlugAvailable({
          slug: service.validateCampaignSlug(slug.trim()),
          excludeId: excludeId || null
        });

      res.json({ available });

    } catch (err) {

      console.error(err);

      res
        .status(err.message === 'Invalid campaign slug' ? 400 : 500)
        .json({ error: 'אירעה שגיאה בלתי צפויה' });

    }

  };

exports.deleteCampaign =
  async (req, res) => {

    try {

      await service.deleteCampaign({

        userId:     req.user.id,
        userRoleId: req.user.roleId,
        campaignId: req.params.id,

      });

      res.json({ success: true });

    } catch (err) {

      console.error(err);

      res
        .status(err.status || getStatusCode(err))
        .json({ error: getErrorMessage(err) });

    }

  };

exports.setCampaignVisibility =
  async (req, res) => {

    try {

      const isHidden = req.body.is_hidden === true;

      await service.setCampaignVisibility({
        userId:     req.user.id,
        campaignId: req.params.id,
        isHidden,
      });

      res.json({ success: true, is_hidden: isHidden });

    } catch (err) {

      console.error(err);

      res
        .status(err.status || getStatusCode(err))
        .json({ error: getErrorMessage(err) });

    }

  };

exports.requestPublish = async (req, res) => {
  try {
    await service.requestPublish({
      userId: req.user.id,
      campaignId: req.params.id,
    });
    res.status(409).json({ error: getErrorMessage(new Error('Explicit publication required')) });
  } catch (err) {
    console.error(err);
    res
      .status(err.status || getStatusCode(err))
      .json({ error: getErrorMessage(err) });
  }
};

exports.adviseCampaign = async (req, res) => {
  try {
    const response = await campaignAdvisorAgent.advise(req.params.id, req.user.id);
    res.json(response);
  } catch (err) {
    console.error(err);
    res
      .status(err.status || getStatusCode(err))
      .json({ error: getErrorMessage(err) });
  }
};

exports.generateCampaignMetadata = async (req, res) => {
  try {
    const response = await campaignAdvisorAgent.generateMetadata(req.params.id, req.user.id);
    res.json(response);
  } catch (err) {
    console.error(err);
    res
      .status(err.status || getStatusCode(err))
      .json({ error: getErrorMessage(err) });
  }
};

exports.updateMyAmbassadorRecord = async (req, res) => {
  try {
    const record = await service.updateMyAmbassadorRecord(req.user.id, req.params.campaignId, req.body);
    res.json({ ambassador: record });
  } catch (err) {
    const status = err.message === 'Unauthorized' ? 403 : err.message === 'Ambassador not found' ? 404
      : err.message === 'Slug taken' ? 409
      : err.message === 'No fields supplied' || err.message === 'Slug too short' ? 400 : 500;
    res.status(status).json({ error: err.message });
  }
};

exports.myAmbassadorRecord = async (req, res) => {
  try {
    const record = await service.myAmbassadorRecord(req.user.id, req.params.campaignId);
    res.json({ ambassador: record });
  } catch (err) {
    const status = err.message === 'Unauthorized' ? 403 : err.message === 'Ambassador not found' ? 404 : 500;
    res.status(status).json({ error: err.message });
  }
};

exports.myAmbassadorCampaigns = async (req, res) => {
  try {
    const campaigns = await service.myAmbassadorCampaigns(req.user.id);
    res.json({ campaigns });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
};