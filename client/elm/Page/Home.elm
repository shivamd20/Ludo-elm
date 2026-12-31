module Page.Home exposing (Model, Msg, init, update, view)

import Api
import Browser.Navigation as Nav
import Html exposing (Html, text)
import Html.Attributes as A
import Html.Events exposing (onBlur, onInput, onSubmit)
import Http
import Route
import Session exposing (Session)
import Ui


type alias Model =
    { size : Int
    , code : String
    , creating : Bool
    , problem : Maybe String
    , waiting : Int
    }


type Msg
    = GotFeed (Result Http.Error Api.Feed)
    | PickedSize Int
    | TypedName String
    | LeftName
    | TypedCode String
    | SubmittedCode
    | PressedCreate
    | Created (Result Http.Error String)


init : Session -> ( Model, Cmd Msg )
init session =
    ( { size = 2, code = "", creating = False, problem = Nothing, waiting = 0 }
    , Api.feed session Nothing GotFeed
    )


update : Nav.Key -> Msg -> Session -> Model -> ( Model, Session, Cmd Msg )
update key msg session model =
    case msg of
        GotFeed (Ok { waiting }) ->
            ( { model | waiting = waiting }, session, Cmd.none )

        GotFeed (Err _) ->
            ( model, session, Cmd.none )

        PickedSize size ->
            ( { model | size = size }, session, Cmd.none )

        TypedName name ->
            ( model, { session | name = String.left 16 name }, Cmd.none )

        LeftName ->
            let
                name =
                    String.trim session.name

                saved =
                    { session
                        | name =
                            if name == "" then
                                "Player"

                            else
                                name
                    }
            in
            ( model, saved, Session.save saved )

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

        PressedCreate ->
            ( { model | creating = True, problem = Nothing }, session, Api.createRoom model.size Created )

        Created (Ok code) ->
            ( model, session, Nav.pushUrl key (Route.toString (Route.Room code)) )

        Created (Err error) ->
            ( { model
                | creating = False
                , problem =
                    Just
                        (case error of
                            Http.BadStatus 429 ->
                                "That is a lot of rooms. Try again in a minute."

                            _ ->
                                "Could not make a room. Check your connection and try again."
                        )
              }
            , session
            , Cmd.none
            )


view : Session -> Model -> Html Msg
view session model =
    Html.main_ [ A.class "home" ]
        [ Html.header [ A.class "home-title" ]
            [ Html.h1 [] [ text "Ludo" ]
            , Html.p [] [ text "Race your four pawns home. No sign-up, just play." ]
            ]
        , Html.section [ A.class "panel home-panel" ]
            [ Html.label [ A.class "field" ]
                [ Html.span [] [ text "Playing as" ]
                , Html.input
                    [ A.value session.name
                    , A.maxlength 16
                    , A.autocomplete False
                    , A.spellcheck False
                    , onInput TypedName
                    , onBlur LeftName
                    ]
                    []
                ]
            , Html.div [ A.class "field" ]
                [ Html.span [] [ text "Players" ]
                , Ui.segmented
                    { label = "Number of players"
                    , options = [ ( 2, "2" ), ( 3, "3" ), ( 4, "4" ) ]
                    , selected = model.size
                    , onSelect = PickedSize
                    }
                ]
            , Ui.button
                { label =
                    if model.creating then
                        "Setting up…"

                    else
                        "Play with friends"
                , class = "primary"
                , onPress =
                    if model.creating then
                        Nothing

                    else
                        Just PressedCreate
                }
            , Ui.linkButton
                { label = "Find a match", class = "secondary", href = Route.toString (Route.Match model.size) }
            , if model.waiting > 0 then
                Html.p [ A.class "hint" ]
                    [ text
                        (if model.waiting == 1 then
                            "1 person is waiting for a match"

                         else
                            String.fromInt model.waiting ++ " people are waiting for a match"
                        )
                    ]

              else
                text ""
            , case model.problem of
                Just problem ->
                    Html.p [ A.class "problem", A.attribute "role" "alert" ] [ text problem ]

                Nothing ->
                    text ""
            , Html.form [ A.class "join", onSubmit SubmittedCode ]
                [ Html.input
                    [ A.value model.code
                    , A.placeholder "Room code"
                    , A.attribute "aria-label" "Room code"
                    , A.attribute "autocapitalize" "characters"
                    , A.autocomplete False
                    , A.spellcheck False
                    , onInput TypedCode
                    ]
                    []
                , Html.button
                    [ A.type_ "submit", A.class "button secondary", A.disabled (String.length model.code /= 6) ]
                    [ text "Join" ]
                ]
            ]
        , Html.footer [ A.class "home-footer" ]
            [ Html.a [ A.href (Route.toString Route.History) ] [ text "Past games" ]
            , Html.details [ A.class "rules" ]
                [ Html.summary [] [ text "How to play" ]
                , Html.ul [ A.class "panel" ]
                    (List.map (\rule -> Html.li [] [ text rule ])
                        [ "Roll a 6 to bring a pawn out of your yard."
                        , "Land on an opponent to send their pawn back. Starred squares are safe."
                        , "Roll again after a 6, a capture, or bringing a pawn home."
                        , "Three 6s in a row and you lose the turn."
                        , "Reach the centre by exact roll. All four pawns home wins."
                        , "You have 20 seconds per turn. If you drop out, a bot plays until you return."
                        ]
                    )
                ]
            ]
        ]
