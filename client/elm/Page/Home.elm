module Page.Home exposing (Model, Msg, init, update, view)

import Api
import Blessing
import Browser.Navigation as Nav
import Family
import Html exposing (Html, text)
import Html.Attributes as A
import Html.Events exposing (onClick, onInput, onSubmit)
import Http
import Profile
import Route
import Session exposing (Session)
import Task
import Treasure
import Ui exposing (Icon(..))
import Words exposing (Lang(..), pick)


type alias Model =
    { sheet : Maybe Sheet
    , code : String
    , creating : Maybe Kind
    , problem : Maybe Problem
    , waiting : Int
    , today : String
    }


type Kind
    = Solo
    | Friends


type Problem
    = TooMany
    | Offline


type Sheet
    = Me
    | Rules
    | Code
    | Saying Int


type Msg
    = GotFeed (Result Http.Error Api.Feed)
    | GotToday String
    | ToggledLanguage
    | PickedSize Int
    | PickedLength Int
    | Opened Sheet
    | Closed
    | PressedBlessing
    | ProfileMsg Profile.Msg
    | TypedCode String
    | SubmittedCode
    | PressedCreate Kind
    | Created (Result Http.Error String)


init : Session -> ( Model, Cmd Msg )
init session =
    ( { sheet = Nothing, code = "", creating = Nothing, problem = Nothing, waiting = 0, today = "" }
    , Cmd.batch [ Api.feed session Nothing GotFeed, Task.perform GotToday Blessing.today ]
    )


update : Nav.Key -> Msg -> Session -> Model -> ( Model, Session, Cmd Msg )
update key msg session model =
    let
        keep next =
            ( model, next, Session.save next )
    in
    case msg of
        GotFeed (Ok { waiting }) ->
            ( { model | waiting = waiting }, session, Cmd.none )

        GotFeed (Err _) ->
            ( model, session, Cmd.none )

        GotToday today ->
            if session.blessed /= today && session.rolls > 0 then
                -- Someone who has played before gets their blessing on arrival; a newcomer gets to the game first.
                bless { model | today = today } session

            else
                ( { model | today = today }, session, Cmd.none )

        PressedBlessing ->
            bless model session

        ToggledLanguage ->
            keep
                { session
                    | lang =
                        if session.lang == Hindi then
                            English

                        else
                            Hindi
                }

        PickedSize size ->
            keep { session | size = size }

        PickedLength each ->
            keep { session | each = each }

        Opened sheet ->
            ( { model | sheet = Just sheet }, session, Cmd.none )

        Closed ->
            ( { model | sheet = Nothing }, session, Cmd.none )

        ProfileMsg sub ->
            keep (Profile.update sub session)

        TypedCode code ->
            ( { model | code = code |> String.toUpper |> String.filter Char.isAlphaNum |> String.left 6 }
            , session
            , Cmd.none
            )

        SubmittedCode ->
            ( model
            , session
            , if String.length model.code == 6 then
                Nav.pushUrl key (Route.toString (Route.Room model.code))

              else
                Cmd.none
            )

        PressedCreate kind ->
            let
                next =
                    { session | met = session.met || kind == Friends }
            in
            ( { model | creating = Just kind, problem = Nothing }
            , next
            , Cmd.batch
                [ Session.save next
                , Api.createRoom { solo = kind == Solo, size = session.size, each = session.each } Created
                ]
            )

        Created (Ok code) ->
            ( model, session, Nav.pushUrl key (Route.toString (Route.Room code)) )

        Created (Err error) ->
            ( { model
                | creating = Nothing
                , problem =
                    Just
                        (case error of
                            Http.BadStatus 429 ->
                                TooMany

                            _ ->
                                Offline
                        )
              }
            , session
            , Cmd.none
            )


{-| One lamp a day, with a saying. Pressing again the same day just repeats the saying.
-}
bless : Model -> Session -> ( Model, Session, Cmd Msg )
bless model session =
    if session.blessed == model.today || model.today == "" then
        ( { model | sheet = Just (Saying (session.blessings - 1)) }, session, Cmd.none )

    else
        let
            next =
                { session | blessed = model.today, blessings = session.blessings + 1, lamps = session.lamps + 1 }
        in
        ( { model | sheet = Just (Saying session.blessings) }
        , next
        , Cmd.batch
            [ Session.save next
            , Session.speak next { who = Just Family.Dadaji, after = False } (Blessing.nth next.lang session.blessings)
            ]
        )


view : Session -> Model -> Html Msg
view session model =
    let
        w =
            pick session.lang
    in
    Html.main_ [ A.class "home" ]
        [ Html.header [ A.class "home-top" ]
            [ Html.button [ A.type_ "button", A.class "language", onClick ToggledLanguage ]
                [ text (w "English" "हिन्दी") ]
            , Html.h1 [] [ text (w "लूडो" "Ludo") ]
            ]
        , Html.div [ A.class "home-extras" ]
            [ Html.button
                [ A.type_ "button"
                , A.classList [ ( "pill", True ), ( "fresh", model.today /= "" && session.blessed /= model.today ) ]
                , onClick PressedBlessing
                ]
                [ Html.img [ A.src (Family.picture Family.Dadaji), A.alt "" ] []
                , text (w "आज का आशीर्वाद" "Today's blessing")
                ]
            , Html.a [ A.class "pill", A.href (Route.toString Route.Treasure) ]
                [ Ui.lampCount session.lamps, text (w "ख़ज़ाना" "Treasure") ]
            ]
        , Html.section [ A.class "panel home-panel" ]
            [ Html.button [ A.type_ "button", A.class "me", onClick (Opened Me) ]
                [ Ui.portrait session.face
                , Html.span []
                    [ Html.small [] [ text (w "आपका नाम" "Your name") ]
                    , Html.strong [] [ text (Session.named session) ]
                    ]
                , Html.u [] [ text (w "बदलें" "Change") ]
                ]
            , Html.div [ A.class "setup" ]
                [ Html.div []
                    [ Html.span [] [ text (w "खिलाड़ी" "Players") ]
                    , Ui.segmented
                        { label = w "कितने खिलाड़ी" "Number of players"
                        , options = [ ( 2, "2" ), ( 3, "3" ), ( 4, "4" ) ]
                        , selected = session.size
                        , onSelect = PickedSize
                        }
                    ]
                , Html.div []
                    [ Html.span [] [ text (w "खेल" "Game") ]
                    , Ui.segmented
                        { label = w "खेल कितना लंबा" "Length of the game"
                        , options = [ ( 2, w "छोटा" "Short" ), ( 4, w "पूरा" "Full" ) ]
                        , selected = session.each
                        , onSelect = PickedLength
                        }
                    ]
                ]
            , bigButton
                { icon = Play
                , class = "primary"
                , title = w "अभी खेलें" "Play now"
                , note = w "घरवालों के साथ (कंप्यूटर)" "With the family (computer)"
                , busy = model.creating == Just Solo
                , onPress = PressedCreate Solo
                }
            , bigButton
                { icon = Chat
                , class = "whatsapp"
                , title = w "अपनों को बुलाएँ" "Invite your people"
                , note = w "WhatsApp पर न्योता भेजें" "Send an invitation on WhatsApp"
                , busy = model.creating == Just Friends
                , onPress = PressedCreate Friends
                }
            , Html.a [ A.class "button big secondary", A.href (Route.toString (Route.Match session.size)) ]
                [ Ui.icon Globe
                , Html.span []
                    [ Html.strong [] [ text (w "ऑनलाइन खेलें" "Play online") ]
                    , Html.small []
                        [ text
                            (if model.waiting > 0 then
                                w
                                    (String.fromInt model.waiting ++ " लोग अभी इंतज़ार में हैं")
                                    (String.fromInt model.waiting ++ " waiting right now")

                             else
                                w "किसी नए साथी के साथ" "With someone new"
                            )
                        ]
                    ]
                ]
            , case model.problem of
                Just problem ->
                    Html.p [ A.class "problem", A.attribute "role" "alert" ]
                        [ text
                            (case problem of
                                TooMany ->
                                    w "बहुत सारे खेल बन गए। एक मिनट बाद फिर कोशिश करें।" "That is a lot of games. Try again in a minute."

                                Offline ->
                                    w "खेल शुरू नहीं हो पाया। इंटरनेट देखकर फिर कोशिश करें।" "Could not start a game. Check your connection and try again."
                            )
                        ]

                Nothing ->
                    text ""
            ]
        , Html.footer [ A.class "home-footer" ]
            [ link (Opened Rules) (w "कैसे खेलें" "How to play")
            , link (Opened Code) (w "कोड है?" "Have a code?")
            , Html.a [ A.class "text-button", A.href (Route.toString Route.History) ] [ text (w "पुराने खेल" "Past games") ]
            ]
        , case model.sheet of
            Just sheet ->
                Ui.sheet { onClose = Closed, closeLabel = w "बंद करें" "Close" } (viewSheet session model sheet)

            Nothing ->
                text ""
        ]


link : msg -> String -> Html msg
link msg label =
    Html.button [ A.type_ "button", A.class "text-button", onClick msg ] [ text label ]


bigButton : { icon : Icon, class : String, title : String, note : String, busy : Bool, onPress : msg } -> Html msg
bigButton config =
    Html.button
        [ A.type_ "button"
        , A.class ("button big " ++ config.class)
        , A.disabled config.busy
        , onClick config.onPress
        ]
        [ Ui.icon config.icon
        , Html.span [] [ Html.strong [] [ text config.title ], Html.small [] [ text config.note ] ]
        ]


viewSheet : Session -> Model -> Sheet -> List (Html Msg)
viewSheet session model sheet =
    let
        w =
            pick session.lang

        done label =
            Ui.button { label = label, class = "primary", onPress = Just Closed }
    in
    case sheet of
        Me ->
            List.map (Html.map ProfileMsg) (Profile.view { voice = True } session)
                ++ [ done (w "ठीक है" "Done") ]

        Rules ->
            [ Html.h2 [] [ text (w "कैसे खेलें" "How to play") ]
            , Html.ul [ A.class "rules" ]
                (List.map (\rule -> Html.li [] [ text rule ])
                    [ w "6 आने पर मोहरा बाहर निकलता है।" "A 6 brings a pawn out."
                    , w "किसी के मोहरे पर पहुँचे, तो वह वापस अपने घर जाता है।" "Land on someone's pawn and it goes back to its yard."
                    , w "★ वाले खाने पर कोई नहीं काट सकता।" "On a ★ square, nobody can take you."
                    , w "6 आए, मोहरा काटें या घर पहुँचाएँ, तो एक और बारी।" "A 6, a capture or a pawn brought home gives you another turn."
                    , w "लगातार तीन बार 6 आया, तो बारी गई।" "Three 6s in a row and you lose the turn."
                    , w "जिसके सारे मोहरे पहले बीच में पहुँचे, वह जीता।" "First to bring every pawn to the centre wins."
                    , w "हर बारी के लिए 20 सेकंड मिलते हैं।" "You have 20 seconds for each turn."
                    ]
                )
            , Html.p [ A.class "hint" ]
                [ text
                    (w "लूडो भारत के पुराने खेल पचीसी से निकला है। छोटे खेल में हर खिलाड़ी के दो मोहरे होते हैं और एक पहले से बाहर होता है।"
                        "Ludo comes from pachisi, an old Indian game. In a short game everyone has two pawns, and one starts outside."
                    )
                ]
            , done (w "समझ गए" "Got it")
            ]

        Code ->
            [ Html.h2 [] [ text (w "खेल का कोड" "Game code") ]
            , Html.form [ A.class "join", onSubmit SubmittedCode ]
                [ Html.input
                    [ A.value model.code
                    , A.placeholder "ABC234"
                    , A.attribute "aria-label" (w "खेल का कोड" "Game code")
                    , A.attribute "autocapitalize" "characters"
                    , A.autocomplete False
                    , A.spellcheck False
                    , onInput TypedCode
                    ]
                    []
                , Html.button
                    [ A.type_ "submit", A.class "button primary", A.disabled (String.length model.code /= 6) ]
                    [ text (w "खेल में जाएँ" "Join the game") ]
                ]
            ]

        Saying n ->
            [ Html.div [ A.class "blessing" ]
                [ Html.img [ A.src (Family.smiling Family.Dadaji), A.alt (Family.name session.lang Family.Dadaji) ] []
                , Html.blockquote [] [ text (Blessing.nth session.lang n) ]
                , Html.p [ A.class "gift" ] [ Ui.lamp, text (w "आज का एक दीया आपका" "Today's lamp is yours") ]
                , case Treasure.promise session of
                    Just label ->
                        Html.p [ A.class "hint" ] [ text label ]

                    Nothing ->
                        text ""
                ]
            , done (w "धन्यवाद, दादाजी" "Thank you, Dadaji")
            ]
