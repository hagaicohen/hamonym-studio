def select_template(campaign):
    hero = campaign["hero"]
    # Panorama is proposed for an editorial introduction or substantial side content.
    # No side columns are activated by the offline profile.
    large_intro = sum(len(x["text"]) for x in campaign["summary"]) >= 200
    has_side_content = len(campaign["rewards"]) > 4
    if (hero["type"] == "video" and large_intro) or has_side_content:
        return {"recommended":"panorama","candidateTemplate":"panorama",
                "reason":"Substantial introduction or editorial side content. Use ordinary flow until independent slots are approved.",
                "desktop":"HERO then introduction and story", "mobile":"stack",
                "conditionalDependencies":["STUDIO-02","STUDIO-03"]}
    return {"recommended":"nature","candidateTemplate":"nature","reason":"Single HERO and linear editorial story.",
            "desktop":"linear content","mobile":"stack","conditionalDependencies":[]}
