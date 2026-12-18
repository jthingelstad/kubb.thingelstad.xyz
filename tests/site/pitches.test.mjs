// The pitches stack (infra/pitches.json, throwing-wood-pitches): what it creates, the
// api role's exact grants, the table and games bucket as the old rooms stack's were, the
// cutover wiring in the site and delivery stacks, and the naming rule (AGENTS.md
// "Hosting": everything new is throwing-wood-*, no new kubb-xyz name).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  gamesBucketOf,
  pulledPath,
  pullPrefixes,
  TEST_PITCHES,
} from "../../tools/games.mjs";

const json = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const pitches = await json("infra/pitches.json");
const R = pitches.Resources;

test("the pitches stack: exactly these resources, named throwing-wood", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(R).map(([id, r]) => [id, r.Type])),
    {
      PitchesTable: "AWS::DynamoDB::Table",
      AccountsTable: "AWS::DynamoDB::Table",
      GamesBucket: "AWS::S3::Bucket",
      GamesBucketPolicy: "AWS::S3::BucketPolicy",
      ProdPushSecret: "AWS::SecretsManager::Secret",
      ApiLogGroup: "AWS::Logs::LogGroup",
      ApiRole: "AWS::IAM::Role",
      ApiFunction: "AWS::Lambda::Function",
      ApiUrl: "AWS::Lambda::Url",
      SiteApiRole: "AWS::IAM::Role",
      SiteApiFunction: "AWS::Lambda::Function",
      SiteApiUrl: "AWS::Lambda::Url",
      SiteApiUrlPermission: "AWS::Lambda::Permission",
      SiteApiUrlInvokePermission: "AWS::Lambda::Permission",
      ApiUrlPermission: "AWS::Lambda::Permission",
      ApiUrlInvokePermission: "AWS::Lambda::Permission",
      OriginKey: "AWS::SecretsManager::Secret",
      CardKey: "AWS::SecretsManager::Secret",
      MailConfigurationSet: "AWS::SES::ConfigurationSet",
      MailSender: "AWS::SES::EmailIdentity",
      WebApiLocalLogs: "AWS::Logs::LogGroup",
      WebApiRole: "AWS::IAM::Role",
      WebApiFunction: "AWS::Lambda::WebFunction",
      WebApiRevision: "AWS::Lambda::WebFunctionRevision",
      WebApiEndpoint: "AWS::Lambda::WebFunctionEndpoint",
      WebApiAccess: "AWS::Lambda::ResourcePolicy",
    },
  );
  // the origin key is generated like the push secret, never a parameter
  assert.equal(R.OriginKey.Properties.Name, "throwing-wood/api-origin-key");
  assert.ok(R.OriginKey.Properties.GenerateSecretString);
  assert.ok(!("SecretString" in R.OriginKey.Properties));
  // and so is the card key, which the pitch Worker shares (PROTOCOL.md section 3b)
  assert.equal(R.CardKey.Properties.Name, "throwing-wood/card-key");
  assert.ok(R.CardKey.Properties.GenerateSecretString);
  assert.ok(!("SecretString" in R.CardKey.Properties));
  assert.equal(R.ApiFunction.Properties.FunctionName, "throwing-wood-api");
  // the shared push secret, unused since 2026-12-02, was deleted on 2026-12-04
  assert.equal(R.PushSecret, undefined);
  assert.equal(pitches.Outputs.PushSecretArn, undefined);
  assert.equal(
    R.ProdPushSecret.Properties.Name,
    "throwing-wood/push-secret-production",
  );
  assert.ok(R.ProdPushSecret.Properties.GenerateSecretString);
  assert.ok(!("SecretString" in R.ProdPushSecret.Properties));
  // the dev Worker and its keys were removed on 2026-12-02 (docs/PITCH-SERVER.md
  // "Signing keys"): no dev signing key, no dev bearer key
  for (const id of ["DevPushSecret", "DevKey"]) assert.equal(R[id], undefined);
  assert.doesNotMatch(JSON.stringify(pitches), /push-secret-dev|pitch-dev-key/);
  assert.equal(
    R.ApiLogGroup.Properties.LogGroupName,
    "/aws/lambda/throwing-wood-api",
  );
  // the stack is throwing-wood-pitches, so its bucket is throwing-wood-pitches-games-<account>
  assert.deepEqual(R.GamesBucket.Properties.BucketName, {
    "Fn::Sub": "${AWS::StackName}-games-${AWS::AccountId}",
  });
  for (const o of Object.values(pitches.Outputs))
    if (o.Export) assert.match(o.Export.Name, /^throwing-wood-/);
  assert.doesNotMatch(JSON.stringify(pitches), /—|kubb-xyz/);
});

// As the old rooms stack's table and bucket were (that stack was deleted on 2026-11-21):
// on demand, TTL on `exp`, no point-in-time recovery, deleted with the stack; the bucket
// kept when the stack goes, private, SSE-S3, owner enforced, TLS only, no versioning or
// lifecycle.
test("the pitches table and games bucket", () => {
  const table = R.PitchesTable;
  assert.equal(table.DeletionPolicy, undefined);
  assert.equal(table.Properties.BillingMode, "PAY_PER_REQUEST");
  assert.deepEqual(table.Properties.KeySchema, [
    { AttributeName: "pk", KeyType: "HASH" },
    { AttributeName: "sk", KeyType: "RANGE" },
  ]);
  assert.deepEqual(table.Properties.TimeToLiveSpecification, {
    AttributeName: "exp",
    Enabled: true,
  });
  assert.equal(table.Properties.PointInTimeRecoverySpecification, undefined);
  const bucket = R.GamesBucket;
  assert.equal(bucket.DeletionPolicy, "Retain");
  assert.equal(bucket.UpdateReplacePolicy, "Retain");
  assert.deepEqual(bucket.Properties.BucketEncryption, {
    ServerSideEncryptionConfiguration: [
      { ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } },
    ],
  });
  assert.deepEqual(bucket.Properties.PublicAccessBlockConfiguration, {
    BlockPublicAcls: true,
    BlockPublicPolicy: true,
    IgnorePublicAcls: true,
    RestrictPublicBuckets: true,
  });
  assert.deepEqual(bucket.Properties.OwnershipControls, {
    Rules: [{ ObjectOwnership: "BucketOwnerEnforced" }],
  });
  assert.equal(bucket.Properties.VersioningConfiguration, undefined);
  // kept for good, but for the retired dev Worker's pushes (games/dev/), test play,
  // 14 days: no longer written, kept until what is there has expired; and the kept
  // replays' backups (replays/), a year and a day, as long as the table keeps a replay;
  // the error reports (errors/), a year and a day
  assert.deepEqual(bucket.Properties.LifecycleConfiguration, {
    Rules: [
      {
        Id: "DevPushesExpire",
        Status: "Enabled",
        Prefix: "games/dev/",
        ExpirationInDays: 14,
      },
      {
        Id: "ReplayBackupsExpire",
        Status: "Enabled",
        Prefix: "replays/",
        ExpirationInDays: 366,
      },
      // the clients' error reports (errors/), a year and a day (API.md "An error report")
      {
        Id: "ErrorReportsExpire",
        Status: "Enabled",
        Prefix: "errors/",
        ExpirationInDays: 366,
      },
    ],
  });
  const [tls] = R.GamesBucketPolicy.Properties.PolicyDocument.Statement;
  assert.equal(tls.Effect, "Deny");
  assert.deepEqual(tls.Condition, { Bool: { "aws:SecureTransport": "false" } });
  assert.equal(
    pitches.Parameters.AllowedOrigins.Default,
    "https://throwingwood.com,https://play.throwingwood.com",
  );
});

test("the push function answers pushes alone and can only archive what pushes keep", () => {
  const f = R.ApiFunction.Properties;
  assert.equal(f.Environment.Variables.API_ROUTES, "push");
  const policy = R.ApiRole.Properties.Policies[0].PolicyDocument.Statement;
  // a one-device match's recording, read for its background check (API.md "Badges"):
  // read only, and nothing else of the client's
  const check = policy.find((s) => s.Sid === "CheckDeviceGames");
  assert.equal(check.Action, "s3:GetObject");
  assert.deepEqual(check.Resource, {
    "Fn::Sub": "${GamesBucket.Arn}/games/browser/*",
  });
  assert.doesNotMatch(
    JSON.stringify(policy.filter((s) => s !== check)),
    /games\/browser|reports\/|OriginKey/,
  );
  assert.deepEqual(policy.find((s) => s.Sid === "RecordGames").Resource, [
    { "Fn::Sub": "${GamesBucket.Arn}/games/pitch/*" },
    { "Fn::Sub": "${GamesBucket.Arn}/replays/*" },
  ]);
});

test("the client function runs behind the edge and can only archive client records", () => {
  const f = R.SiteApiFunction.Properties;
  assert.deepEqual(f.Code, R.ApiFunction.Properties.Code);
  assert.deepEqual(f.Role, { "Fn::GetAtt": ["SiteApiRole", "Arn"] });
  assert.equal(
    f.ReservedConcurrentExecutions +
      R.ApiFunction.Properties.ReservedConcurrentExecutions,
    10,
  );
  const env = f.Environment.Variables;
  assert.equal(env.API_ROUTES, "site");
  assert.equal(env.ORIGIN_GATE, "on");
  assert.deepEqual(env.ORIGIN_KEY_ARN, { Ref: "OriginKey" });
  // the client function signs player cards; the push function never reads the key
  assert.deepEqual(env.CARD_KEY_ARN, { Ref: "CardKey" });
  assert.equal(
    R.ApiFunction.Properties.Environment.Variables.CARD_KEY_ARN,
    undefined,
  );
  assert.doesNotMatch(JSON.stringify(R.ApiRole.Properties.Policies), /CardKey/);
  assert.ok(!Object.keys(env).some((k) => k.startsWith("PUSH_")));
  const policy = R.SiteApiRole.Properties.Policies[0].PolicyDocument.Statement;
  assert.doesNotMatch(
    JSON.stringify(policy),
    /PushSecret|games\/pitch|games\/dev/,
  );
  const writes = [
    { "Fn::Sub": "${GamesBucket.Arn}/games/browser/*" },
    { "Fn::Sub": "${GamesBucket.Arn}/reports/*" },
    { "Fn::Sub": "${GamesBucket.Arn}/errors/*" },
    { "Fn::Sub": "${GamesBucket.Arn}/replays/*" },
  ];
  assert.deepEqual(
    policy.find((s) => s.Sid === "RecordGames").Resource,
    writes,
  );
  // the Web Function that replaces it writes the same
  assert.deepEqual(
    R.WebApiRole.Properties.Policies[0].PolicyDocument.Statement.find(
      (s) => s.Sid === "RecordGames",
    ).Resource,
    writes,
  );
  // a one-device match read back for its score sheet (API.md "A game's score
  // sheet"): those recordings alone, and only read
  const read = policy.find((s) => s.Sid === "ReadGames");
  assert.equal(read.Action, "s3:GetObject");
  assert.deepEqual(read.Resource, {
    "Fn::Sub": "${GamesBucket.Arn}/games/browser/*",
  });
  assert.deepEqual(R.SiteApiUrl.Properties.TargetFunctionArn, {
    Ref: "SiteApiFunction",
  });
  assert.deepEqual(
    R.SiteApiUrlInvokePermission.Properties.InvokedViaFunctionUrl,
    true,
  );
  // a device match's check runs on the push function (API.md "Badges"): both client
  // functions may start it, and name it
  for (const role of ["SiteApiRole", "WebApiRole"]) {
    const ask = R[role].Properties.Policies[0].PolicyDocument.Statement.map(
      (s) => s["Fn::If"]?.[1] ?? s,
    ).find((s) => s.Sid === "DeviceChecks");
    assert.equal(ask.Action, "lambda:InvokeFunction", role);
    assert.deepEqual(ask.Resource, {
      "Fn::Sub":
        "arn:${AWS::Partition}:lambda:${AWS::Region}:${AWS::AccountId}:function:throwing-wood-api",
    });
  }
  assert.equal(env.CHECK_FUNCTION, R.ApiFunction.Properties.FunctionName);
});

test("the api role: exactly its grants, no wildcard resource", () => {
  const st = R.ApiRole.Properties.Policies[0].PolicyDocument.Statement;
  const by = Object.fromEntries(st.filter((s) => s.Sid).map((s) => [s.Sid, s]));
  assert.deepEqual(Object.keys(by).sort(), [
    "CheckDeviceGames",
    "Logs",
    "PitchItems",
    "PushSecret",
    "RecordGames",
    "RuntimeSecret",
    "WatchItems",
  ]);
  assert.deepEqual(by.PitchItems.Action, [
    "dynamodb:GetItem",
    "dynamodb:PutItem",
    "dynamodb:UpdateItem",
    "dynamodb:DeleteItem",
  ]);
  assert.deepEqual(by.PitchItems.Resource, {
    "Fn::GetAtt": ["PitchesTable", "Arn"],
  });
  assert.deepEqual(
    by.PitchItems.Condition["ForAllValues:StringLike"]["dynamodb:LeadingKeys"],
    ["pitch#*", "share#*", "shares#*", "games#*", "reports#*"],
  );
  assert.equal(by.RecordGames.Action, "s3:PutObject");
  assert.deepEqual(
    by.RecordGames.Resource.map((r) => r["Fn::Sub"]),
    ["${GamesBucket.Arn}/games/pitch/*", "${GamesBucket.Arn}/replays/*"],
  );
  assert.equal(by.PushSecret.Action, "secretsmanager:GetSecretValue");
  // legacy signing is retired: off is its only value, and only the production
  // Worker's key is granted (never the shared legacy key)
  assert.equal(pitches.Parameters.LegacyPushSigning.Default, "off");
  assert.deepEqual(pitches.Parameters.LegacyPushSigning.AllowedValues, ["off"]);
  assert.equal(pitches.Conditions.AcceptLegacyPushes, undefined);
  assert.deepEqual(by.PushSecret.Resource, { Ref: "ProdPushSecret" });
  assert.deepEqual(by.Logs.Action, [
    "logs:CreateLogStream",
    "logs:PutLogEvents",
  ]);
  const reels = st.find((s) => s["Fn::If"])["Fn::If"];
  assert.equal(reels[0], "HasReels");
  assert.equal(reels[1].Action, "lambda:InvokeFunction");
  assert.deepEqual(reels[1].Resource, { Ref: "ReelsFunctionArn" });
  assert.ok(!JSON.stringify(st).includes('"*"'), "no wildcard resource");
  const env = R.ApiFunction.Properties.Environment.Variables;
  assert.deepEqual(env.TABLE, { Ref: "PitchesTable" });
  assert.deepEqual(env.GAMES_BUCKET, { Ref: "GamesBucket" });
  assert.equal(env.PUSH_SECRET_ARN, undefined);
  assert.equal(env.PUSH_DEV_SECRET_ARN, undefined);
  assert.deepEqual(env.PUSH_PROD_SECRET_ARN, { Ref: "ProdPushSecret" });
  assert.deepEqual(env.ORIGIN_KEY_ARN, { Ref: "OriginKey" });
  assert.deepEqual(env.ORIGIN_GATE, { Ref: "OriginGate" });
});

// The origin gate is off unless asked for, and rolls out without an outage: the
// pitches stack makes the key, the site stack sends it once given its ARN, and only
// then may the function hold to it (backend/api/API.md "The origin gate").
test("the origin gate: off by default in both stacks, the key by dynamic reference only", async () => {
  assert.equal(pitches.Parameters.OriginGate.Default, "off");
  assert.deepEqual(pitches.Parameters.OriginGate.AllowedValues, ["off", "on"]);
  assert.deepEqual(pitches.Outputs.OriginKeyArn.Value, { Ref: "OriginKey" });
  const site = await json("infra/site.json");
  assert.equal(site.Parameters.ApiOriginKeyArn.Default, "");
  const api =
    site.Resources.Distribution.Properties.DistributionConfig.Origins.find(
      (o) => o["Fn::If"]?.[1]?.Id === "api",
    )["Fn::If"][1];
  const [cond, headers, none] = api.OriginCustomHeaders["Fn::If"];
  assert.equal(cond, "HasApiOriginKey");
  assert.deepEqual(none, { Ref: "AWS::NoValue" });
  assert.equal(headers[0].HeaderName, "x-throwing-wood-edge");
  assert.equal(
    JSON.stringify(headers[0].HeaderValue),
    JSON.stringify({
      "Fn::Join": [
        "",
        [
          "{{resolve:secretsmanager:",
          { Ref: "ApiOriginKeyArn" },
          ":SecretString}}",
        ],
      ],
    }),
  );
  assert.deepEqual(site.Outputs.ApiOriginHeader.Value, {
    "Fn::If": ["HasApiOriginKey", "on", "off"],
  });
  const deployment = await json("infra/deployment.json");
  assert.equal(
    deployment.apiOriginGate,
    true,
    "the verified deployment requires the origin header",
  );
  const { ORIGIN_HEADER } = await import("../../backend/api/checks.mjs");
  assert.equal(ORIGIN_HEADER, headers[0].HeaderName);
});

// The SES sender for throwingwood.com (2026-12-08, for the sign-in mail of accounts): DKIM
// and a bounce domain, so DMARC's p=reject passes, and its own configuration set that
// never sends again to an address that bounced or complained. The records it needs are in
// projects-sysadmin's throwingwood.com zone stack (mail records are the owner's call),
// written from the DkimRecords and MailFromRecords outputs.
test("the SES sender: throwingwood.com, DKIM, bounce domain, its own configuration set", () => {
  const sender = R.MailSender.Properties;
  assert.equal(sender.EmailIdentity, "throwingwood.com");
  assert.equal(
    sender.DkimSigningAttributes.NextSigningKeyLength,
    "RSA_2048_BIT",
  );
  assert.equal(
    sender.MailFromAttributes.MailFromDomain,
    "bounce.throwingwood.com",
  );
  assert.deepEqual(sender.ConfigurationSetAttributes.ConfigurationSetName, {
    Ref: "MailConfigurationSet",
  });
  const set = R.MailConfigurationSet.Properties;
  assert.equal(set.Name, "throwing-wood");
  assert.deepEqual(set.SuppressionOptions.SuppressedReasons, [
    "BOUNCE",
    "COMPLAINT",
  ]);
  for (const id of ["DkimRecords", "MailFromRecords", "MailConfigurationSet"])
    assert.ok(pitches.Outputs[id], id);
});

// Accounts (backend/api/API.md "Accounts", "The accounts table"): a table of their own,
// kept if the stack goes, that only the client function may read and write; the sign-in
// mail from the stack's sender alone; the hand-kept keys' secret read, never made here.
test("the accounts table and the client function's grants for it", () => {
  const t = R.AccountsTable;
  assert.equal(t.DeletionPolicy, "Retain");
  assert.equal(t.UpdateReplacePolicy, "Retain");
  assert.equal(t.Properties.TableName, "throwing-wood-accounts");
  assert.equal(t.Properties.BillingMode, "PAY_PER_REQUEST");
  assert.deepEqual(t.Properties.KeySchema, R.PitchesTable.Properties.KeySchema);
  assert.deepEqual(t.Properties.TimeToLiveSpecification, {
    AttributeName: "exp",
    Enabled: true,
  });
  const st = R.SiteApiRole.Properties.Policies[0].PolicyDocument.Statement;
  const by = Object.fromEntries(st.filter((s) => s.Sid).map((s) => [s.Sid, s]));
  assert.deepEqual(by.AccountItems.Action, [
    "dynamodb:GetItem",
    "dynamodb:PutItem",
    "dynamodb:UpdateItem",
    "dynamodb:DeleteItem",
    "dynamodb:Query",
  ]);
  assert.deepEqual(by.AccountItems.Resource, {
    "Fn::GetAtt": ["AccountsTable", "Arn"],
  });
  assert.equal(by.SignInMail.Action, "ses:SendEmail");
  assert.deepEqual(by.SignInMail.Condition.StringEquals["ses:FromAddress"], {
    "Fn::Sub": "play@${MailSender}",
  });
  assert.match(
    by.RuntimeSecret.Resource["Fn::Sub"],
    /:secret:throwing-wood\/api-runtime-\*$/,
  );
  // the push function sends no mail, and reaches only Watch a pitch's rows (a pitch's
  // watchers and place, an account's devices, a device's account; API.md "Watch a
  // pitch"): never an address, a login or a limit
  const push = JSON.stringify(R.ApiRole);
  assert.doesNotMatch(push, /ses:/);
  const pst = R.ApiRole.Properties.Policies[0].PolicyDocument.Statement;
  const pby = Object.fromEntries(
    pst.filter((s) => s.Sid).map((s) => [s.Sid, s]),
  );
  assert.deepEqual(pby.WatchItems.Resource, {
    "Fn::GetAtt": ["AccountsTable", "Arn"],
  });
  assert.deepEqual(
    pby.WatchItems.Condition["ForAllValues:StringLike"]["dynamodb:LeadingKeys"],
    // tag#: a kept game's tag (API.md "Tags"); list#: a kept game refreshes its pitch's
    // row on the list of pitches; first#: a recount may take a first badge's place in
    // line (a device match's background check, API.md "Badges")
    ["pitch#*", "acct#*", "device#*", "tag#*", "list#*", "first#*"],
  );
  assert.deepEqual(pby.RuntimeSecret.Resource, by.RuntimeSecret.Resource);
  const pushEnv = R.ApiFunction.Properties.Environment.Variables;
  assert.deepEqual(pushEnv.ACCOUNTS_TABLE, { Ref: "AccountsTable" });
  assert.deepEqual(pushEnv.APNS_TEAM_ID, { Ref: "ApnsTeamId" });
  assert.equal(pitches.Parameters.ApnsTeamId.Default, "");
  assert.equal(pushEnv.MAIL_FROM, undefined);
  const env = R.SiteApiFunction.Properties.Environment.Variables;
  assert.deepEqual(env.ACCOUNTS_TABLE, { Ref: "AccountsTable" });
  assert.equal(env.RUNTIME_SECRET, "throwing-wood/api-runtime");
  assert.deepEqual(env.MAIL_CONFIGURATION_SET, { Ref: "MailConfigurationSet" });
  assert.deepEqual(env.TURNSTILE_MODE, { Ref: "TurnstileMode" });
  assert.equal(pitches.Parameters.TurnstileMode.Default, "observe");
});

// No alert mails anyone: no budget, no CloudWatch alarm, no SNS topic. The
// owner removed the three alarms and the whole-account budget on 2026-11-30 and wants
// none added (backend/api/API.md "No budget, no alarms"). No address is in this public
// repository. No expiry rule on what is kept for good.
test("alerts: no budget and no alarm at all; the games bucket keeps games and reports", () => {
  assert.ok(!("AlertEmail" in pitches.Parameters));
  const types = Object.values(R).map((r) => r.Type);
  assert.ok(!types.includes("AWS::Budgets::Budget"));
  assert.ok(!types.includes("AWS::CloudWatch::Alarm"));
  assert.ok(!types.includes("AWS::SNS::Topic"));
  assert.ok(!types.includes("AWS::SNS::Subscription"));
  assert.doesNotMatch(JSON.stringify(pitches), /@[a-z0-9-]+\.[a-z]/i);
  const rules = R.GamesBucket.Properties.LifecycleConfiguration.Rules;
  assert.deepEqual(
    rules.map((r) => r.Prefix),
    ["games/dev/", "replays/", "errors/"],
  );
});

test("the old rooms stack is gone from the repository and the deployment record", async () => {
  await assert.rejects(fs.access("infra/rooms.json"));
  const deployment = await json("infra/deployment.json");
  assert.ok(!("rooms" in deployment));
  assert.ok(!("rooms" in deployment.stacks));
  assert.ok(!("wsRoute" in deployment));
  const site = await json("infra/site.json");
  assert.doesNotMatch(JSON.stringify(site), /RoomsApiDomain|HasRooms|"\/ws"/);
  const delivery = await json("infra/delivery.json");
  assert.doesNotMatch(JSON.stringify(delivery), /RoomsFunctionName|rooms\/\*/);
});

test("on since 2026-11-21; the site and delivery stacks take the pitches stack's names", async () => {
  const deployment = await json("infra/deployment.json");
  assert.equal(deployment.pitchesStack, true);
  assert.equal(deployment.pitches.functionName, "throwing-wood-api");
  assert.match(deployment.pitches.codeKey, /^api\/[0-9a-f]{64}\.zip$/);
  assert.equal(deployment.stacks.pitches, "throwing-wood-pitches");
  assert.equal(deployment.stackTagOverrides.pitches.Project, "throwing-wood");
  assert.ok(!("pitchApi" in deployment));
  const site = await json("infra/site.json");
  assert.match(site.Parameters.ApiDomain.Description, /throwing-wood-pitches/);
  assert.match(site.Parameters.PitchTable.Description, /throwing-wood-pitches/);
  const pages =
    site.Resources.PagesRole.Properties.Policies[0].PolicyDocument.Statement;
  assert.deepEqual(
    pages.find((s) => s.Sid === "ReadPitches").Condition[
      "ForAllValues:StringLike"
    ]["dynamodb:LeadingKeys"],
    ["pitch#*"],
  );
  // the pitch's record (its name for the preview) is read from the accounts table:
  // GetItem alone, pitch#* keys alone, and only with an AccountsTable (2026-12-11)
  const places = pages.find((s) => s["Fn::If"]?.[1]?.Sid === "ReadPlaces")[
    "Fn::If"
  ];
  assert.equal(places[0], "HasPagesPlaces");
  assert.deepEqual(places[2], { Ref: "AWS::NoValue" });
  assert.equal(places[1].Action, "dynamodb:GetItem");
  assert.equal(
    places[1].Resource["Fn::Sub"],
    "arn:${AWS::Partition}:dynamodb:${AWS::Region}:${AWS::AccountId}:table/${AccountsTable}",
  );
  assert.deepEqual(places[1].Condition, {
    "ForAllValues:StringLike": { "dynamodb:LeadingKeys": ["pitch#*"] },
  });
  assert.match(site.Parameters.AccountsTable.Description, /AccountsTableName/);
  assert.deepEqual(
    site.Resources.PagesRevision.Properties.ServiceConfig.EnvironmentVariables
      .ACCOUNTS_TABLE,
    {
      "Fn::If": [
        "HasPagesPlaces",
        { Ref: "AccountsTable" },
        { Ref: "AWS::NoValue" },
      ],
    },
  );
  // the accounts table is named nowhere else in the site stack
  assert.equal(JSON.stringify(site).match(/AccountsTable\b/g).length, 4);
  // the pitches stack gives its name
  const pitchesStack = await json("infra/pitches.json");
  assert.ok(pitchesStack.Outputs.AccountsTableName);
  // the pages function's TABLE, and its role's table ARNs, are PitchTable (the reel
  // function reads no table since the reels went: docs/CHECKS.md)
  assert.doesNotMatch(JSON.stringify(site), /RoomsTable/);
  assert.equal(
    JSON.stringify(site).match(/"TABLE":\{"Ref":"PitchTable"\}/g).length,
    1,
  );
  assert.equal(
    JSON.stringify(site).match(/table\/\$\{PitchTable\}/g).length,
    1,
  );
  const delivery = await json("infra/delivery.json");
  assert.equal(delivery.Parameters.ApiFunctionName.Default, "");
  assert.match(
    delivery.Parameters.ApiFunctionName.Description,
    /throwing-wood-api/,
  );
});

// The naming rule: kubb-xyz lives on only in the two live stacks' templates and the
// deployment record of what is live. Anything else under infra/, the tools and the api
// function names nothing kubb-xyz.
test("no new kubb-xyz names outside the live stacks", async () => {
  const LIVE = new Set([
    "infra/site.json",
    "infra/delivery.json",
    "infra/deployment.json",
  ]);
  const files = [];
  for (const dir of ["infra", "tools", "backend/api"])
    for (const entry of await fs.readdir(dir, {
      recursive: true,
      withFileTypes: true,
    }))
      if (entry.isFile())
        files.push(path.join(entry.parentPath ?? entry.path, entry.name));
  assert.ok(files.includes("infra/pitches.json"));
  for (const file of files) {
    if (LIVE.has(file)) continue;
    assert.doesNotMatch(
      await fs.readFile(file, "utf8"),
      /kubb-xyz/,
      `${file} names kubb-xyz`,
    );
  }
});

test("the pull tools: the pitches games bucket once it is on, its push layout", () => {
  assert.equal(gamesBucketOf({}), null);
  assert.equal(
    gamesBucketOf({ pitchesStack: false, pitches: { gamesBucket: "new" } }),
    null,
  );
  assert.equal(
    gamesBucketOf({ pitchesStack: true, pitches: { gamesBucket: "new" } }),
    "new",
  );
  assert.equal(gamesBucketOf({ pitchesStack: true }), null);
  const push = "games/pitch/abcdefgh/1763700000000/0001-000002.json.gz";
  assert.deepEqual(pulledPath(push), [
    "pitch",
    "abcdefgh",
    "1763700000000",
    "0001-000002.json.gz",
  ]);
  assert.equal(pulledPath(push, { room: "bcdefghj" }), null);
  assert.equal(pulledPath(push, { since: 1763700000001 }), null);
  const browser = "games/browser/2026-11-21/1763700000000-abcd2345.json.gz";
  assert.equal(pulledPath(browser).length, 3);
  assert.equal(pulledPath(browser, { room: "abcdefgh" }), null);
  // test play stays out unless --dev: the dev Worker's pushes and the known test
  // pitches that predate the dev prefix (2026-11-22)
  const devPush = "games/dev/pitch/abcdefgh/1763700000000/0001-000002.json.gz";
  assert.equal(pulledPath(devPush), null);
  assert.deepEqual(pulledPath(devPush, { dev: true }), [
    "dev",
    "pitch",
    "abcdefgh",
    "1763700000000",
    "0001-000002.json.gz",
  ]);
  // one pitch with --dev lists its folder under games/dev/ too: a dev pitch's records
  // are only there
  assert.deepEqual(pullPrefixes(), ["games/"]);
  assert.deepEqual(pullPrefixes({ dev: true }), ["games/"]);
  assert.deepEqual(pullPrefixes({ room: "abcdefgh" }), [
    "games/pitch/abcdefgh/",
  ]);
  assert.deepEqual(pullPrefixes({ room: "abcdefgh", dev: true }), [
    "games/pitch/abcdefgh/",
    "games/dev/pitch/abcdefgh/",
  ]);
  assert.deepEqual(TEST_PITCHES, [
    "qatrnmtgx",
    "qawn6mk9tp",
    "qawnbszxah",
    "qawnyk9xtg",
  ]);
  for (const code of TEST_PITCHES) {
    const key = `games/pitch/${code}/1763800000000/0001-000003.json.gz`;
    assert.equal(pulledPath(key), null, code);
    assert.equal(pulledPath(key, { dev: true }).length, 4, code);
  }
  for (const bad of [
    "games/abcdefgh/1763700000000-000002.json.gz", // the old rooms server's

    "games/pitch/abcdefgh/1763700000000/x.json.gz",
    "games/pitch/ABC/1763700000000/0001-000002.json.gz",
    "reports/2026-11-21/1763700000000-abcd2345.json.gz",
    "games/abcdefgh/notes.txt",
  ])
    assert.equal(pulledPath(bad), null, bad);
});

// The site api's Web Function (API.md "The site api on Lambda Web Functions"): the site
// api function's permissions, environment and limits, no wider, its logs in the api's
// log group, and only the site's distribution may call it.
test("the site api Web Function keeps the site api function's limits", () => {
  for (const id of [
    "WebApiLocalLogs",
    "WebApiRole",
    "WebApiFunction",
    "WebApiRevision",
    "WebApiEndpoint",
    "WebApiAccess",
  ])
    assert.equal(R[id].Condition, "HasWebApi", id);
  assert.equal(
    R.WebApiFunction.Properties.FunctionName,
    "throwing-wood-web-api",
  );
  // the same permissions, statement for statement, but for the logs it may write
  const statements = (id) =>
    R[id].Properties.Policies[0].PolicyDocument.Statement;
  const logs = (list) => list.find((st) => st.Sid === "Logs");
  const others = (list) => list.filter((st) => st.Sid !== "Logs");
  assert.deepEqual(
    others(statements("WebApiRole")),
    others(statements("SiteApiRole")),
  );
  assert.deepEqual(
    logs(statements("WebApiRole")).Action,
    logs(statements("SiteApiRole")).Action,
  );
  assert.deepEqual(logs(statements("WebApiRole")).Resource, [
    { "Fn::GetAtt": ["ApiLogGroup", "Arn"] },
    { "Fn::GetAtt": ["WebApiLocalLogs", "Arn"] },
  ]);
  assert.equal(
    R.WebApiLocalLogs.Properties.LogGroupName,
    "/aws/lambda/throwing-wood-api.local",
  );
  assert.deepEqual(
    R.WebApiRole.Properties.AssumeRolePolicyDocument,
    R.SiteApiRole.Properties.AssumeRolePolicyDocument,
  );
  // the same environment (the bundle has no source maps to enable), the same timeout,
  // the same logs
  const rev = R.WebApiRevision;
  assert.equal(rev.DeletionPolicy, "Retain");
  const service = rev.Properties.ServiceConfig;
  const { NODE_OPTIONS, ...env } =
    R.SiteApiFunction.Properties.Environment.Variables;
  assert.equal(NODE_OPTIONS, "--enable-source-maps");
  // a Web Function refuses an empty variable: the reel names are left out when empty,
  // which the api reads the same as empty
  const unwrap = (value) =>
    value?.["Fn::If"]?.[2]?.Ref === "AWS::NoValue" ? value["Fn::If"][1] : value;
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(service.EnvironmentVariables).map(([k, v]) => [
        k,
        unwrap(v),
      ]),
    ),
    env,
  );
  assert.deepEqual(
    service.EnvironmentVariables.REELS_FUNCTION["Fn::If"][0],
    "HasReels",
  );
  assert.deepEqual(
    service.EnvironmentVariables.REEL_ENGINES["Fn::If"][0],
    "HasReelEngines",
  );
  assert.equal(service.EnvironmentVariables.API_ROUTES, "site");
  assert.equal(service.EnvironmentVariables.ORIGIN_GATE, "on");
  assert.equal(service.TimeoutSeconds, R.SiteApiFunction.Properties.Timeout);
  assert.equal(service.MaxConcurrencyPerEnvironment, 16);
  assert.deepEqual(service.TelemetryConfig.LoggingConfig.LogGroup, {
    Ref: "ApiLogGroup",
  });
  assert.deepEqual(rev.Properties.Description, { Ref: "WebApiCodeKey" });
  assert.equal(
    rev.Properties.BuildConfig.RuntimeConfig.Runtime,
    R.SiteApiFunction.Properties.Runtime,
  );
  // signed by CloudFront only, two environments at most, 100 requests a second
  const ep = R.WebApiEndpoint.Properties;
  assert.equal(ep.AuthType, "IamAuth");
  assert.equal(ep.EndpointName, "live");
  assert.deepEqual(ep.ScalingConfig, { MaxEnvironments: 2 });
  assert.deepEqual(ep.ThrottleConfig, { RateLimit: 100 });
  const [grant] = R.WebApiAccess.Properties.PolicyDocument.Statement;
  assert.deepEqual(grant.Principal, { Service: "cloudfront.amazonaws.com" });
  assert.equal(grant.Action, "lambda:InvokeWebFunctionEndpoint");
  assert.deepEqual(grant.Condition.StringEquals["aws:SourceArn"], {
    "Fn::Sub":
      "arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/${DistributionId}",
  });
});
